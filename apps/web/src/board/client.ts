import { ReplicaCache, remember, type Pending } from './offline.js'
import { PersonalHistory } from './history.js'
import { canEdit, type Role, demoSession, type DemoRole } from '@mirro/shared'
import {
  coordinateLimit,
  type CursorPoint,
  type Peer,
  Board,
  InvalidPatch,
  serverMessage,
  type Note,
  type Patch,
} from '@mirro/crdt'
import {
  type Drawing,
  createRequest,
  isTemporary,
  requestTimeoutMs,
  submitCreation,
} from './requests.js'

export function reconnectDelay(attempt: number) {
  return Math.min(500 * 2 ** attempt, 10000)
}

export interface OfflineIdentity {
  board: string
  offlineUser: string
}
type Identity = DemoRole | OfflineIdentity | { board: string; token: string; user?: { id: string } }

export interface View {
  cached?: boolean
  restored?: boolean
  cacheError?: boolean
  notes: Note[]
  editable: boolean
  status: 'Expired' | 'Connecting' | 'Live' | 'Saving' | 'Offline' | 'Rejected'
  role: Role | null
  draft: Note[]
  waitingForCreation: boolean
  canUndo: boolean
  canRedo: boolean
  pending: number
}

const decode = (data: string) => Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
const encode = (data: Uint8Array) => btoa(String.fromCharCode(...data))

export class BoardClient {
  private readonly collaborators = new Map<string, Peer>()
  private pointerTimer = 0
  private latestPointer: CursorPoint | null = null
  onPeers: ((peers: Peer[]) => void) | null = null

  listPeers() {
    return [...this.collaborators.values()]
  }

  cursor(point: CursorPoint | null) {
    if (!this.connected) return
    // Keep only the newest position, including the last move before the pointer stops.
    this.latestPointer =
      point && Math.abs(point.x) <= coordinateLimit && Math.abs(point.y) <= coordinateLimit
        ? point
        : null
    if (!this.latestPointer) {
      clearTimeout(this.pointerTimer)
      this.flushPointer()
    } else if (!this.pointerTimer) {
      this.pointerTimer = window.setTimeout(() => this.flushPointer(), 50)
    }
  }

  private flushPointer() {
    this.pointerTimer = 0
    const socket = this.socket
    if (!this.connected || socket?.readyState !== WebSocket.OPEN || socket.bufferedAmount > 65536)
      return
    socket.send(JSON.stringify({ kind: 'cursor', point: this.latestPointer }))
  }

  private doc = new Board()
  private history = new PersonalHistory(this.doc)
  private role: Role | null = null
  private draft: Note[] = []
  private readonly pending = new Map<string, Pending>()
  private socket?: WebSocket
  private notes: Note[] = []
  private version = 0
  private generation = 0
  private reconnectTimer = 0
  private attempts = 0
  private creation: ReturnType<typeof createRequest> | undefined
  beforeRemoteEdit: ((anchor: Board['anchorSelection']) => void) | null = null
  private editable = false
  private connected = false
  private rejected = false
  private expired = false
  private token = ''
  private board = ''

  constructor(
    private readonly identity: Identity,
    private readonly render: (view: View) => void,
  ) {}

  private cache?: ReplicaCache
  private opened = false
  private cacheError = false
  private restored = false
  private saving = 0
  private saved = Promise.resolve()

  private async resume() {
    const who = this.identity
    if (typeof indexedDB === 'undefined') {
      this.cacheError = true
      return
    }
    if (typeof who !== 'string' && !('offlineUser' in who) && !who.user) return
    try {
      let scope: string
      if (typeof who === 'string') scope = 'demo:' + who
      else {
        const user = 'offlineUser' in who ? who.offlineUser : who.user?.id
        if (!user) return
        scope = user + ':' + who.board
        remember(who.board, user)
      }
      this.cache = new ReplicaCache(scope)
      const entry = await this.cache.read()
      if (!entry || this.generation) return
      const replica = new Board()
      replica.apply(entry.snapshot)
      this.notes = replica.notes()
      this.doc = replica
      this.history = new PersonalHistory(replica)
      this.generation = entry.generation
      this.role = entry.role
      this.editable = canEdit(entry.role)
      this.draft = entry.draft
      for (const [id, edit] of entry.pending) this.pending.set(id, edit)
      this.publish()
    } catch {
      this.cacheError = true
    }
  }

  private persist() {
    const cache = this.cache
    if (!cache || !this.role || !this.generation || this.cacheError) return
    // Coalesce bursts while IndexedDB is busy. Snapshot and outbox always describe
    // the same replica, including an edit that committed but lost its ack.
    if (this.saving) {
      this.saving = 2
      return
    }
    this.saving = 1
    this.saved = this.flush(cache)
  }

  private async flush(cache: ReplicaCache) {
    try {
      while (this.saving && this.role) {
        await cache.save({
          generation: this.generation,
          role: this.role,
          snapshot: Uint8Array.from(this.doc.snapshot()),
          pending: [...this.pending],
          draft: this.draft,
        })
        this.saving--
      }
    } catch {
      this.cacheError = true
      this.saving = 0
    }
    this.publish()
  }

  async discard() {
    await this.saved
    await this.cache?.discard().catch(() => {})
  }

  private clearPeers() {
    this.collaborators.clear()
    this.onPeers?.([])
    clearTimeout(this.pointerTimer)
    this.pointerTimer = 0
    this.latestPointer = null
  }

  private status(): View['status'] {
    if (this.expired) return 'Expired'
    if (this.rejected) return 'Rejected'
    if (!this.connected) return this.generation ? 'Offline' : 'Connecting'
    return this.pending.size ? 'Saving' : 'Live'
  }

  private publish() {
    this.render({
      cached: !!this.cache && this.generation > 0 && !this.saving && !this.cacheError,
      cacheError: this.cacheError,
      restored: this.restored,
      waitingForCreation: this.creation?.confirmed === true,
      notes: this.notes,
      role: this.role,
      draft: this.draft,
      editable: this.editable,
      status: this.status(),
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      pending: this.pending.size,
    })
  }

  private apply(data: string) {
    this.beforeRemoteEdit?.(this.doc.anchorSelection.bind(this.doc))
    this.doc.apply(decode(data))
    this.notes = this.doc.notes()
    // An HTTP success and the socket broadcast can arrive in either order.
    const request = this.creation
    if (request && this.editable && this.doc.storedId(request.id)) {
      if (!request.recorded) {
        this.history.created(request.id)
        request.recorded = true
      }
      if (request.confirmed) this.creation = undefined
    }
  }

  private reject(expired = false) {
    this.expired = expired && typeof this.identity !== 'string'
    this.rejected = true
    this.editable = false
    this.stop()
    this.publish()
  }

  private detachPending() {
    const changed = new Set(Array.from(this.pending.values()).flatMap((edit) => edit.ids))
    this.draft = [...this.draft, ...this.notes.filter((note) => changed.has(note.id))]
    this.pending.clear()
  }
  private reconnect(version: number) {
    if (version !== this.version) return
    this.connected = false
    this.clearPeers()
    this.publish()
    if (navigator.onLine) {
      this.reconnectTimer = window.setTimeout(
        () => void this.connect(),
        reconnectDelay(this.attempts++),
      )
    }
  }

  expire() {
    this.reject(true)
  }

  offline() {
    this.stop()
    this.connected = false
    this.clearPeers()
    this.publish()
  }

  async connect() {
    if (this.rejected) return
    clearTimeout(this.reconnectTimer)
    const version = ++this.version
    if (!this.opened && typeof window !== 'undefined') {
      await this.resume()
      if (version !== this.version) return
      this.opened = true
    }
    if (navigator.onLine === false) return
    if (typeof this.identity !== 'string' && 'offlineUser' in this.identity) {
      // Reauthenticate and load the current membership before replay.
      await this.saved
      if (version === this.version) location.reload()
      return
    }
    try {
      if (typeof this.identity === 'string') {
        const response = await fetch('/api/demo/session', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(this.identity),
          signal: AbortSignal.timeout(requestTimeoutMs),
        })
        if (version !== this.version) return
        if (isTemporary(response.status)) return this.reconnect(version)
        if (!response.ok) return this.reject()
        const credentials = demoSession.parse(await response.json())
        if (version !== this.version) return
        this.token = credentials.token
        this.board = credentials.board
      } else {
        this.token = this.identity.token
        this.board = this.identity.board
      }
      const protocol = location.protocol === 'https:' ? 'wss' : 'ws'
      const socket = new WebSocket(`${protocol}://${location.host}/sync/${this.board}`)
      this.socket = socket
      socket.onopen = () =>
        socket.send(JSON.stringify({ kind: 'join', token: this.token, presence: true }))
      socket.onclose = (event) => {
        if (version !== this.version) return
        if (event.code === 1008) return this.reject()
        this.reconnect(version)
      }
      socket.onmessage = (event) => {
        if (version !== this.version) return
        try {
          const message = serverMessage.parse(JSON.parse(event.data))
          switch (message.kind) {
            case 'state': {
              const switched = !!this.generation && this.generation !== message.generation
              this.restored ||= switched
              this.generation = message.generation
              this.role = message.role
              this.editable = canEdit(message.role)
              if (switched || !this.editable) {
                this.creation = undefined
                this.history.reset()
                if (this.pending.size) {
                  this.detachPending()
                }
                // A merge cannot remove optimistic edits or replace a generation.
                this.beforeRemoteEdit = null
                this.doc = new Board()
                this.history = new PersonalHistory(this.doc)
              }
              this.apply(message.data)
              this.connected = true
              if (!this.pending.size) this.attempts = 0
              for (const { frame } of this.pending.values()) socket.send(frame)
              break
            }
            case 'peer':
              this.collaborators.set(message.peer.id, message.peer)
              this.onPeers?.(this.listPeers())
              return
            case 'leave':
              this.collaborators.delete(message.id)
              this.onPeers?.(this.listPeers())
              return
            case 'update':
              this.apply(message.data)
              break
            case 'ack':
              this.pending.delete(message.id)
              this.attempts = 0
              break
            case 'error':
              if (message.code === 'SYNC_UNAVAILABLE' || message.code === 'STALE_BOARD_REVISION')
                return socket.close()
              if (message.code === 'BOARD_EDIT_DENIED' && this.connected && !this.editable) return
              if (message.code === 'INVALID_UPDATE' || message.code === 'DUPLICATE_OPERATION') {
                // Quarantine the rejected document. The next join must start from clean state.
                this.detachPending()
                this.doc = new Board()
                this.history = new PersonalHistory(this.doc)
                this.notes = []
                this.persist()
              }
              if (message.code === 'UNAUTHORIZED') return this.reject(true)
              return this.reject()
          }
          this.persist()
          this.publish()
        } catch {
          this.reject()
        }
      }
    } catch {
      this.reconnect(version)
    }
  }

  stop() {
    this.version++
    clearTimeout(this.reconnectTimer)
    this.clearPeers()
    this.connected = false
    this.socket?.close()
  }

  edit(id: string, changes: Patch) {
    return this.gesture(new Map([[id, changes]]))
  }

  gesture(changes: ReadonlyMap<string, Patch>) {
    if (!this.editable || this.rejected || !changes.size) return
    try {
      const change = this.history.gesture(changes)
      if (change) this.send(change.bytes, change.ids)
    } catch (error) {
      if (error instanceof InvalidPatch) return error.message
      this.reject()
    }
  }

  reverse(forward: boolean) {
    if (!this.editable || this.rejected) return
    const change = this.history.reverse(forward)
    if (change) this.send(change.bytes, change.ids)
    else this.publish()
  }

  private send(bytes: Uint8Array, ids: string[]) {
    const data = encode(bytes)
    this.notes = this.doc.notes()
    const operation = crypto.randomUUID()
    const frame = JSON.stringify({ kind: 'edit', generation: this.generation, id: operation, data })
    this.pending.set(operation, { frame, ids })
    this.persist()
    if (this.connected && this.socket?.readyState === WebSocket.OPEN) this.socket.send(frame)
    this.publish()
  }

  async add(input: Drawing) {
    if (!this.connected || !this.editable) return
    if (this.creation?.confirmed) return
    this.creation ??= createRequest(input)
    const request = this.creation
    const outcome = await submitCreation(this.board, this.token, this.creation, this.generation)
    if (this.creation !== request && !request.recorded) return
    if (outcome === 'created') request.confirmed = true
    const waiting = outcome === 'retry' || (request.confirmed && !request.recorded)
    if (!this.editable || !waiting) this.creation = undefined
    if (outcome === 'unauthorized') {
      this.reject(true)
      return
    }
    this.publish()
    return outcome
  }
}

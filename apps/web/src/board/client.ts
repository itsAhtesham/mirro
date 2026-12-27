import { PersonalHistory } from './history.js'
import { canEdit, type Role, demoSession, type DemoRole } from '@mirro/shared'
import { Board, InvalidPatch, serverMessage, type Note, type Patch } from '@mirro/crdt'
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

export interface View {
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
  private doc = new Board()
  private history = new PersonalHistory(this.doc)
  private role: Role | null = null
  private draft: Note[] = []
  private readonly pending = new Map<string, { frame: string; ids: string[] }>()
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
    private readonly identity: DemoRole | { board: string; token: string },
    private readonly render: (view: View) => void,
  ) {}

  private status(): View['status'] {
    if (this.expired) return 'Expired'
    if (this.rejected) return 'Rejected'
    if (!this.connected) return this.generation ? 'Offline' : 'Connecting'
    return this.pending.size ? 'Saving' : 'Live'
  }

  private publish() {
    this.render({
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

  private reconnect(version: number) {
    if (version !== this.version) return
    this.connected = false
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
    this.publish()
  }

  async connect() {
    if (this.rejected || !navigator.onLine) return
    clearTimeout(this.reconnectTimer)
    const version = ++this.version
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
      socket.onopen = () => socket.send(JSON.stringify({ kind: 'join', token: this.token }))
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
            case 'state':
              if (this.generation && this.generation !== message.generation) return this.reject()
              this.generation = message.generation
              this.role = message.role
              this.editable = canEdit(message.role)
              if (!this.editable) {
                this.creation = undefined
                this.history.reset()
              }
              if (!this.editable && this.pending.size) {
                // An optimistic Yjs update cannot be undone by merging the server snapshot.
                const changed = new Set(
                  Array.from(this.pending.values()).flatMap((edit) => edit.ids),
                )
                this.draft = this.notes.filter((note) => changed.has(note.id))
                this.pending.clear()
                this.beforeRemoteEdit = null
                this.doc = new Board()
                this.history = new PersonalHistory(this.doc)
              }
              this.apply(message.data)
              this.connected = true
              if (!this.pending.size) this.attempts = 0
              for (const { frame } of this.pending.values()) socket.send(frame)
              break
            case 'update':
              this.apply(message.data)
              break
            case 'ack':
              this.pending.delete(message.id)
              this.attempts = 0
              break
            case 'error':
              if (message.code === 'SYNC_UNAVAILABLE') return socket.close()
              if (message.code === 'BOARD_EDIT_DENIED' && this.connected && !this.editable) return
              if (message.code === 'UNAUTHORIZED') return this.reject(true)
              return this.reject()
          }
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
    if (this.connected && this.socket?.readyState === WebSocket.OPEN) this.socket.send(frame)
    this.publish()
  }

  async add(input: Drawing) {
    if (!this.connected || !this.editable) return
    if (this.creation?.confirmed) return
    this.creation ??= createRequest(input)
    const request = this.creation
    const outcome = await submitCreation(this.board, this.token, this.creation)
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

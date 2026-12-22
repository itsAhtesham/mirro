import { Board, serverMessage, session, type Note, type Patch, type Role } from '@mirro/crdt'

export interface View {
  notes: Note[]
  editable: boolean
  status: 'Connecting' | 'Live' | 'Saving' | 'Offline' | 'Rejected'
  pending: number
}

const decode = (data: string) => Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
const encode = (data: Uint8Array) => btoa(String.fromCharCode(...data))

export class BoardClient {
  private readonly doc = new Board()
  private readonly pending = new Map<string, string>()
  private socket?: WebSocket
  private notes: Note[] = []
  private version = 0
  private generation = 0
  private retry = 0
  private editable = false
  private connected = false
  private rejected = false
  private token = ''
  private board = ''

  constructor(
    private readonly role: Role,
    private readonly render: (view: View) => void,
  ) {}

  private publish() {
    const pending = this.pending.size
    const status = this.rejected
      ? 'Rejected'
      : this.connected
        ? pending
          ? 'Saving'
          : 'Live'
        : this.generation
          ? 'Offline'
          : 'Connecting'
    if (!this.rejected) this.notes = this.doc.notes()
    this.render({ notes: this.notes, editable: this.editable, status, pending })
  }

  private reject() {
    this.rejected = true
    this.editable = false
    this.stop()
    this.publish()
  }

  private reconnect(version: number) {
    if (version !== this.version) return
    this.connected = false
    this.publish()
    if (navigator.onLine) this.retry = window.setTimeout(() => void this.connect(), 750)
  }

  offline() {
    this.stop()
    this.connected = false
    this.publish()
  }

  async connect() {
    if (this.rejected || !navigator.onLine) return
    clearTimeout(this.retry)
    const version = ++this.version
    try {
      const response = await fetch('/api/demo/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(this.role),
      })
      if (!response.ok) throw new Error('Session unavailable')
      const credentials = session.parse(await response.json())
      if (version !== this.version) return
      this.token = credentials.token
      this.board = credentials.board
      const protocol = location.protocol === 'https:' ? 'wss' : 'ws'
      const socket = new WebSocket(`${protocol}://${location.host}/sync/${this.board}`)
      this.socket = socket
      socket.onopen = () => socket.send(JSON.stringify({ kind: 'join', token: this.token }))
      socket.onclose = () => this.reconnect(version)
      socket.onmessage = (event) => {
        if (version !== this.version) return
        try {
          const message = serverMessage.parse(JSON.parse(event.data))
          switch (message.kind) {
            case 'state':
              if (this.generation && this.generation !== message.generation) return this.reject()
              this.generation = message.generation
              this.editable = message.editable
              if (!this.editable && this.pending.size) return this.reject()
              this.doc.apply(decode(message.data))
              this.connected = true
              for (const frame of this.pending.values()) socket.send(frame)
              break
            case 'update':
              this.doc.apply(decode(message.data))
              break
            case 'ack':
              this.pending.delete(message.id)
              break
            case 'error':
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
    clearTimeout(this.retry)
    this.socket?.close()
  }

  edit(id: string, changes: Patch) {
    if (!this.editable || this.rejected) return
    let data: string
    try {
      data = encode(this.doc.patch(id, changes))
    } catch {
      this.reject()
      return
    }
    const operation = crypto.randomUUID()
    const frame = JSON.stringify({ kind: 'edit', generation: this.generation, id: operation, data })
    this.pending.set(operation, frame)
    if (this.connected && this.socket?.readyState === WebSocket.OPEN) this.socket.send(frame)
    this.publish()
  }

  async add() {
    if (!this.connected || !this.editable) return
    const count = this.doc.notes().length
    const offset = count % 3
    const response = await fetch(`/api/boards/${this.board}/objects`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + this.token,
        'idempotency-key': crypto.randomUUID(),
      },
      body: JSON.stringify({
        type: 'sticky',
        x: offset === 0 ? 0 : offset === 1 ? 260 : -260,
        y: Math.floor(count / 3) * 42,
        w: 232,
        h: 204,
        text: '',
      }),
    })
    if (!response.ok) throw new Error('Could not add a note')
  }
}

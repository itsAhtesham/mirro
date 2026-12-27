import { randomUUID } from 'node:crypto'
import type { CursorPoint, Peer, ServerMessage } from '@mirro/crdt'
import type { Writer } from './writer.js'

type Send = (event: ServerMessage) => void
// A writer represents exactly one authorized board generation. Two tabs sharing
// a token have different connection IDs and leave independently.
const rooms = new WeakMap<Writer, Map<Send, Peer>>()

export function joinPresence(writer: Writer, name: string, send: Send) {
  const room = rooms.get(writer) ?? new Map<Send, Peer>()
  rooms.set(writer, room)
  const peer: Peer = { id: randomUUID(), name, point: null }
  for (const [other, member] of room) {
    send({ kind: 'peer', peer: member })
    other({ kind: 'peer', peer })
  }
  room.set(send, peer)
  let next = 0
  let pending: NodeJS.Timeout | undefined
  function publish() {
    pending = undefined
    if (!room.has(send)) return
    next = peer.point ? performance.now() + 40 : 0
    for (const other of room.keys()) if (other !== send) other({ kind: 'peer', peer })
  }
  return {
    move(point: CursorPoint | null) {
      if (!room.has(send) || (!point && !peer.point)) return
      peer.point = point
      if (!point) {
        clearTimeout(pending)
        publish()
      } else if (!pending) pending = setTimeout(publish, Math.max(0, next - performance.now()))
    },
    leave() {
      clearTimeout(pending)
      if (!room.delete(send)) return
      for (const other of room.keys()) other({ kind: 'leave', id: peer.id })
    },
  }
}

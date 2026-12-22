import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { WebSocket } from 'ws'
import { Board, serverMessage, type ServerMessage } from '@mirro/crdt'

async function exchange(socket: WebSocket, body: unknown): Promise<ServerMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Missing socket response')), 5000)
    socket.once('message', (data) => {
      clearTimeout(timer)
      try {
        resolve(serverMessage.parse(JSON.parse(data.toString())))
      } catch {
        reject(new Error('Malformed socket response'))
      }
    })
    socket.send(JSON.stringify(body))
  })
}

export async function exerciseSocket(
  origin: string,
  board: string,
  token: string | undefined,
  expected: string,
  invalidate?: () => Promise<void>,
) {
  const socket = new WebSocket(origin.replace('http:', 'ws:') + '/sync/' + board, {
    origin,
    handshakeTimeout: 5000,
  })
  try {
    await once(socket, 'open')
    const message = await exchange(socket, { kind: 'join', token })
    if (!invalidate) {
      assert.equal(message.kind, 'error')
      assert.equal(message.code, expected)
      return
    }
    assert.equal(message.kind, 'state')
    assert.equal(message.editable, true)
    const doc = new Board()
    doc.apply(Buffer.from(message.data, 'base64'))
    const [note] = doc.notes()
    assert.ok(note)
    const data = Buffer.from(doc.patch(note.id, { text: 'must not commit' })).toString('base64')
    await invalidate()
    const response = await exchange(socket, {
      kind: 'edit',
      generation: message.generation,
      id: randomUUID(),
      data,
    })
    assert.equal(response.kind, 'error')
    assert.equal(response.code, expected)
  } finally {
    socket.close()
  }
}

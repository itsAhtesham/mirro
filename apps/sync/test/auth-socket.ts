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
    assert.equal(message.role, 'owner')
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

// Hold the original socket across the role change and send a real Yjs edit.
export async function checkReadOnlySocket(
  origin: string,
  board: string,
  token: string,
  role: string,
  downgrade?: () => Promise<void>,
) {
  const socket = new WebSocket(origin.replace('http:', 'ws:') + '/sync/' + board, {
    origin,
    handshakeTimeout: 5000,
  })
  try {
    await once(socket, 'open')
    const state = await exchange(socket, { kind: 'join', token })
    assert.equal(state.kind, 'state')
    assert.equal(state.role, role)
    const doc = new Board()
    doc.apply(Buffer.from(state.data, 'base64'))
    const [note] = doc.notes()
    assert.ok(note)
    if (downgrade) {
      const changed = once(socket, 'message', { signal: AbortSignal.timeout(5000) })
      await downgrade()
      const [data] = await changed
      assert.ok(Buffer.isBuffer(data))
      const next = serverMessage.parse(JSON.parse(data.toString()))
      assert.equal(next.kind, 'state')
      assert.equal(next.role, 'viewer')
    }
    const data = Buffer.from(doc.patch(note.id, { text: 'Forbidden' })).toString('base64')
    const denied = await exchange(socket, {
      kind: 'edit',
      id: randomUUID(),
      generation: state.generation,
      data,
    })
    assert.deepEqual(denied, { kind: 'error', code: 'BOARD_EDIT_DENIED' })
  } finally {
    socket.close()
  }
}

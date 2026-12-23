import { randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { BoardClient, reconnectDelay, type View } from '../apps/web/src/board/client.js'
import { isTemporary } from '../apps/web/src/board/requests.js'
import { Board, clientMessage, textLimit } from '../packages/crdt/src/index.js'

afterEach(() => vi.unstubAllGlobals())

it('increases retry delays up to ten seconds and distinguishes temporary HTTP failures', () => {
  expect([0, 1, 2, 3, 4, 5, 20].map(reconnectDelay)).toEqual([
    500, 1000, 2000, 4000, 8000, 10000, 10000,
  ])
  expect([400, 401, 403, 408, 409, 429, 503].filter(isTemporary)).toEqual([408, 429, 503])
})

it('reuses notes on acknowledgement and stops retrying a denied operation', async () => {
  const board = new Board()
  const id = randomUUID()
  const update = board.create({ id, type: 'sticky', x: 0, y: 0, w: 180, h: 180, text: 'Plan' })
  let operation = ''
  class Socket {
    static OPEN = 1
    readyState = Socket.OPEN
    onmessage?: (event: { data: string }) => void
    close = vi.fn()
    send(data: string) {
      const message = clientMessage.parse(JSON.parse(data))
      if (message.kind === 'edit') operation = message.id
    }
  }
  const socket = new Socket()
  const transport = vi.fn(function () {
    return socket
  })
  vi.stubGlobal('WebSocket', Object.assign(transport, { OPEN: Socket.OPEN }))
  vi.stubGlobal('location', { protocol: 'http:', host: 'localhost' })
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ board: randomUUID(), token: randomUUID() })),
  )
  const views: View[] = []
  const client = new BoardClient('editor', (view) => views.push(view))
  await client.connect()
  const deliver = (body: unknown) => socket.onmessage?.({ data: JSON.stringify(body) })
  deliver({
    kind: 'state',
    role: 'editor',
    generation: 1,
    data: Buffer.from(update).toString('base64'),
  })
  expect(client.edit(id, { text: 'x'.repeat(textLimit + 1) })).toBeTruthy()
  expect(client.edit(id, { text: '\ud800' })).toBeTruthy()
  expect(views.at(-1)).toMatchObject({ status: 'Live', pending: 0, notes: [{ text: 'Plan' }] })
  client.edit(id, { text: 'Plan A' })
  const saving = views.at(-1)
  expect(saving?.status).toBe('Saving')
  deliver({ kind: 'ack', id: operation })
  expect(views.at(-1)?.notes).toBe(saving?.notes)
  expect(views.at(-1)?.status).toBe('Live')
  client.edit(id, { text: 'Draft' })
  deliver({ kind: 'error', code: 'BOARD_EDIT_DENIED' })
  await client.connect()
  expect(transport).toHaveBeenCalledTimes(1)
  expect(views.at(-1)).toMatchObject({
    status: 'Rejected',
    editable: false,
    pending: 1,
    notes: [{ text: 'Draft' }],
  })
})

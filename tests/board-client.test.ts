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
  const { client, views, deliver, transport } = await join(update, (id) => {
    operation = id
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

it.each([true, false])('orders creation and edits with HTTP first = %s', async (httpFirst) => {
  const board = new Board()
  const update = board.snapshot()
  let id = ''
  const { client, views, deliver } = await join(update, (_id, bytes) => board.apply(bytes))
  vi.stubGlobal('fetch', async (_path: string, options: RequestInit) => {
    id = new Headers(options.headers).get('idempotency-key') ?? ''
    if (!httpFirst) broadcast()
    return Response.json({ id })
  })
  const input = { type: 'rect' as const, x: 12, y: 85, w: 140, h: 120, text: '' }
  function broadcast() {
    const bytes = board.create({ id, ...input })
    deliver({ kind: 'update', data: Buffer.from(bytes).toString('base64') })
  }
  expect(await client.add(input)).toBe('created')
  if (httpFirst) {
    expect(views.at(-1)).toMatchObject({ waitingForCreation: true, canUndo: false })
    broadcast()
  }
  expect(views.at(-1)).toMatchObject({ waitingForCreation: false, canUndo: true })
  client.edit(id, { x: 100 })
  client.reverse(false)
  expect(board.notes()).toEqual([{ ...input, id }])
  client.reverse(false)
  expect(board.notes()).toEqual([])
  expect(views.at(-1)?.canUndo).toBe(false)
  client.reverse(true)
  client.reverse(true)
  expect(board.notes()).toEqual([{ ...input, id, x: 100 }])
  client.reverse(false)
  client.edit(id, { y: 190 })
  expect(views.at(-1)?.canRedo).toBe(false)
})

async function join(update: Uint8Array, sent: (id: string, bytes: Uint8Array) => void) {
  class Socket {
    static OPEN = 1
    readyState = Socket.OPEN
    onmessage?: (event: { data: string }) => void
    close = vi.fn()
    send(data: string) {
      const message = clientMessage.parse(JSON.parse(data))
      if (message.kind === 'edit') sent(message.id, Buffer.from(message.data, 'base64'))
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
  return { client, views, deliver, transport }
}

it('keeps a creation ahead of earlier edits when a peer overwrites the newest move', async () => {
  const board = new Board()
  const original = {
    id: randomUUID(),
    type: 'sticky' as const,
    x: 10,
    y: 30,
    w: 140,
    h: 120,
    text: 'Original',
  }
  const { client, views, deliver } = await join(board.create(original), (_id, bytes) =>
    board.apply(bytes),
  )
  client.edit(original.id, { x: 42 })
  let id = ''
  vi.stubGlobal('fetch', async (_url: string, options: RequestInit) => {
    id = new Headers(options.headers).get('idempotency-key') ?? ''
    const created = board.create({ ...original, id, type: 'rect' })
    deliver({ kind: 'update', data: Buffer.from(created).toString('base64') })
    return Response.json({ id })
  })
  await client.add({ type: 'rect', x: 10, y: 30, w: 140, h: 120, text: 'Original' })
  client.edit(id, { x: 60 })
  deliver({ kind: 'update', data: Buffer.from(board.patch(id, { x: 85 })).toString('base64') })
  client.reverse(false)
  expect(board.notes().find((n) => n.id === original.id)?.x).toBe(42)
  expect(board.notes().some((n) => n.id === id)).toBe(false)
  expect(views.at(-1)?.canUndo).toBe(true)
  client.reverse(false)
  expect(board.notes()).toEqual([original])
  client.reverse(true)
  expect(board.notes()).toEqual([{ ...original, x: 42 }])
  client.reverse(true)
  expect(board.notes().find((n) => n.id === id)?.x).toBe(85)
  expect(views.at(-1)?.canRedo).toBe(false)
})

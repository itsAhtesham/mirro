import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { chromium, type Page } from 'playwright'
import { withStorage } from './storage-fixture.js'
import { withServers } from './board-servers.js'
import { demoSession } from '../packages/shared/src/index.js'
import { sticky } from '../packages/crdt/src/index.js'
import { connectDatabase, loadHistory, fixture } from '../packages/database/src/index.js'

import {
  status,
  checkSelection,
  checkOverflow,
  checkPendingRestart,
  checkTemporaryFailure,
  checkLostResponse,
  checkRestReplay,
} from './board-hardening.js'

async function socketProbe(
  page: Page,
  credentials: { board: string; token: string },
  edit: { id: string; data: string },
) {
  return page.evaluate(
    ({ credentials, edit }) =>
      new Promise<string>((resolve, reject) => {
        const socket = new WebSocket('ws://' + location.host + '/sync/' + credentials.board)
        const timer = window.setTimeout(() => socket.close(), 5000)
        socket.onopen = () =>
          socket.send(JSON.stringify({ kind: 'join', token: credentials.token }))
        socket.onmessage = (event) => {
          const message: unknown = JSON.parse(event.data)
          if (!message || typeof message !== 'object' || !('kind' in message)) return
          if (message.kind === 'state')
            socket.send(JSON.stringify({ kind: 'edit', generation: 1, ...edit }))
          if (message.kind === 'error' && 'code' in message) resolve(String(message.code))
          if (message.kind === 'ack' && 'id' in message && message.id === edit.id) {
            resolve('ack')
            socket.close()
          }
        }
        socket.onclose = () => {
          clearTimeout(timer)
          reject(new Error('No edit response'))
        }
      }),
    { credentials, edit },
  )
}

async function clients(address: string, restart: () => Promise<void>, database: string) {
  const browser = await chromium.launch({ channel: process.env.CI ? 'chromium' : 'chrome' })
  const storage = connectDatabase(database)
  try {
    const a = await browser.newPage()
    const b = await browser.newPage()
    const errors: string[] = []
    for (const page of [a, b])
      page.on('pageerror', (e) => {
        console.error(e)
        errors.push(e.message)
      })
    await Promise.all([a.goto(address), b.goto(address + '/?role=editor')])
    await Promise.all([status(a, 'Live'), status(b, 'Live')])
    const login = async (role: string) => {
      const response = await fetch(address + '/api/demo/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(role),
      })
      return demoSession.parse(await response.json())
    }
    const owner = await login('owner')
    const viewer = await login('viewer')
    const path = `${address}/api/boards/${owner.board}/objects`
    const history = async () => (await loadHistory(storage.db, fixture(1).boardId)).board.head
    const read = async () => {
      const response = await fetch(path, {
        headers: { authorization: 'Bearer ' + (await login('owner')).token },
      })
      const body: unknown = await response.json()
      assert.ok(body && typeof body === 'object' && 'objects' in body)
      return sticky.array().parse(body.objects)
    }
    assert.equal((await fetch(path)).status, 401)
    await a.getByRole('button', { name: 'Sticky note' }).click()
    await b.getByRole('textbox').waitFor()
    const [note] = await read()
    assert.ok(note)
    const patch = async (token: string, key: string, body: unknown) => {
      const response = await fetch(path + '/' + note.id, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + token,
          'idempotency-key': key,
        },
        body: JSON.stringify(body),
      })
      return response.status
    }
    const restId = randomUUID()
    const move = async (page: Page) => {
      const grip = await page.locator('.grip').boundingBox()
      assert.ok(grip)
      const x = grip.x + 20,
        y = grip.y + 10
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 70, y + 40, { steps: 5 })
      await page.mouse.up()
    }
    const [, , code] = await Promise.all([
      move(a),
      b.getByRole('textbox').fill('Design'),
      patch(owner.token, restId, { w: 280 }),
    ])
    assert.equal(code, 200)

    async function compare(text: string) {
      for (const page of [a, b]) {
        await page.waitForFunction(
          ({ id, text }) => {
            const note = document.querySelector<HTMLElement>('[data-note]')
            return (
              note !== null &&
              note.dataset.note === id &&
              note.querySelector('textarea')?.value === text &&
              note.dataset.x === '70' &&
              note.dataset.y === '40' &&
              note.offsetWidth === 280
            )
          },
          { id: note?.id, text },
          { timeout: 8000 },
        )
        await status(page, 'Live')
      }
      assert.deepEqual(await read(), [{ ...note, text, x: 70, y: 40, w: 280 }])
    }
    await compare('Design')

    const head = await history()
    assert.equal(await patch(owner.token, restId, { w: 280 }), 200)
    assert.equal(await patch(owner.token, restId, { w: 300 }), 409)
    assert.equal(await patch((await login('editor')).token, restId, { w: 280 }), 409)
    assert.equal(await patch(viewer.token, randomUUID(), { x: 99 }), 403)
    assert.equal(await patch(owner.token, randomUUID(), { role: 'owner' }), 400)
    const log = await loadHistory(storage.db, owner.board)
    const editorId = fixture(1).members.find((member) => member.role === 'editor')?.userId
    const entry = log.log.find((row) => row.origin === 'socket' && row.actorId === editorId)
    assert.ok(entry)
    const replay = { id: entry.operationId, data: entry.payload.toString('base64') }
    assert.equal(await socketProbe(a, viewer, replay), 'BOARD_EDIT_DENIED')
    assert.equal(await socketProbe(a, owner, { id: randomUUID(), data: 'AQID' }), 'INVALID_UPDATE')
    assert.equal(await socketProbe(a, owner, replay), 'DUPLICATE_OPERATION')
    assert.equal(await history(), head)
    await compare('Design')

    await b.context().setOffline(true)
    await status(b, 'Offline')
    await b.getByRole('textbox').fill('Design brief')
    await a.getByRole('textbox').fill('New Design')
    await status(a, 'Live')
    await b.context().setOffline(false)
    await compare('New Design brief')
    const beforeRestart = await history()
    // Retire the running writer in the disposable database. Even a valid patch must
    // stay private if the append transaction rejects this writer's fence.
    await storage.db.execute('UPDATE boards SET writer_fence = writer_fence + 1')
    assert.equal(await patch(owner.token, randomUUID(), { w: 345 }), 409)
    assert.equal(await history(), beforeRestart)
    await compare('New Design brief')
    await restart()
    await Promise.all([status(a, 'Live'), status(b, 'Live')])
    await compare('New Design brief')
    assert.equal(await patch((await login('owner')).token, restId, { w: 280 }), 200)
    assert.equal(await socketProbe(a, await login('editor'), replay), 'ack')
    assert.equal(await history(), beforeRestart)
    await a.reload()
    await compare('New Design brief')
    // Write to the same scalar from disconnected replicas. Either value may win.
    await b.context().setOffline(true)
    await status(b, 'Offline')
    await b.locator('.grip').press('ArrowRight')
    await a.locator('.grip').press('ArrowLeft')
    await status(a, 'Live')
    await b.context().setOffline(false)
    await status(b, 'Live')
    const [result] = await read()
    assert.ok(result && [65, 75].includes(result.x))
    assert.equal(result.text, 'New Design brief')
    for (const page of [a, b]) {
      await page
        .locator(`[data-note="${result.id}"][data-x="${result.x}"]`)
        .waitFor({ timeout: 5000 })
    }
    assert.equal(await history(), beforeRestart + 2)
    await checkSelection(a, b)
    await checkOverflow(a, b, read)
    await checkOverflow(b, a, read)
    await checkPendingRestart(a, b, restart)
    await checkTemporaryFailure(a, b, storage.db)
    await checkLostResponse(a, read)
    await checkRestReplay(path, async () => (await login('owner')).token, restart, read, history)
    assert.deepEqual(errors, [])
  } finally {
    await storage.close()
    await browser.close()
  }
}

test('two independent browser clients, REST, offline merge and durable replay', () =>
  withStorage(async ({ url }) => {
    await withServers(url(), (address, restart) => clients(address, restart, url()))
  }))

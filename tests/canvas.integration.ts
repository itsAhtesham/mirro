import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { chromium, type Page, type Locator } from 'playwright'
import { demoSession } from '../packages/shared/src/index.js'
import { sticky } from '../packages/crdt/src/index.js'
import { withStorage } from './storage-fixture.js'
import { withServers } from './board-servers.js'
import { status } from './board-hardening.js'

async function bounds(locator: Locator) {
  const box = await locator.boundingBox()
  assert.ok(box)
  return { ...box, cx: box.x + box.width / 2, cy: box.y + box.height / 2 }
}

async function drag(page: Page, target: Locator, dx: number, dy: number, cancel = false) {
  const { cx, cy } = await bounds(target)
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + dx, cy + dy, { steps: 5 })
  if (cancel) await page.keyboard.press('Escape')
  await page.mouse.up()
}

async function exercise(url: string) {
  const browser = await chromium.launch({ channel: process.env.CI ? 'chromium' : 'chrome' })
  try {
    const editor = await browser.newPage()
    const viewer = await browser.newPage({ hasTouch: true })
    for (const page of [editor, viewer]) page.setDefaultTimeout(6000)
    await Promise.all([editor.goto(url), viewer.goto(url + '/?role=viewer')])
    await Promise.all([status(editor, 'Live'), status(viewer, 'Live')])
    const session = demoSession.parse(
      await (
        await fetch(url + '/api/demo/session', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify('owner'),
        })
      ).json(),
    )
    const path = url + '/api/boards/' + session.board + '/objects'
    const headers = { authorization: 'Bearer ' + session.token }
    async function read() {
      const body: unknown = await (await fetch(path, { headers })).json()
      assert.ok(body && typeof body === 'object' && 'objects' in body)
      return sticky.array().parse(body.objects)
    }

    await editor.locator('.add-note').click()
    const note = editor.locator('.sticky')
    const grip = editor.locator('.grip')
    await grip.waitFor()
    await viewer.locator('.sticky').waitFor()
    const [original] = await read()
    assert.ok(original)
    const start = await bounds(note)
    await drag(editor, grip, 50, 20, true)
    assert.deepEqual(await bounds(note), start)
    assert.deepEqual(await read(), [original])

    // Zoom around a point away from the centre and verify its board coordinate stays put.
    await editor.mouse.move(start.cx - 180, start.cy + 64)
    await editor.mouse.wheel(0, -Math.log(2) * 500)
    await editor.getByText('200%', { exact: true }).waitFor()
    const enlarged = await bounds(note)
    assert.ok(
      Math.abs(enlarged.cx - start.cx - 180) < 1 && Math.abs(enlarged.cy - start.cy + 64) < 1,
    )
    await editor.mouse.move(enlarged.cx, enlarged.y + 22)
    await editor.mouse.down()
    await editor.mouse.move(enlarged.cx + 20, enlarged.y + 22)
    await editor.mouse.wheel(0, 200)
    await editor.keyboard.press('Escape')
    await editor.mouse.up()
    assert.equal((await bounds(note)).width, enlarged.width)
    await drag(editor, grip, 60, 20)
    await drag(editor, editor.locator('[data-corner=se]'), 40, 20)
    await viewer.locator('[data-x="40"][data-y="15"]').waitFor()
    await status(editor, 'Live')
    const expected = { ...original, x: 40, y: 15, w: original.w + 20, h: original.h + 10 }
    assert.deepEqual(await read(), [expected])
    assert.equal(await viewer.locator('.handle').count(), 0)
    assert.equal(await viewer.locator('.sticky[data-selected=true]').count(), 0)
    await drag(viewer, viewer.locator('.grip'), 60, 40)
    await viewer.locator('.grip').press('ArrowRight')
    await viewer.getByLabel('Zoom out').click()
    await viewer.getByRole('button', { name: 'Hand' }).click()
    const shared = viewer.locator('.sticky')
    const beforePan = await bounds(shared)
    await drag(viewer, viewer.locator('.workspace'), -200, 80)
    const afterPan = await bounds(shared)
    assert.ok(Math.abs(afterPan.cx - beforePan.cx + 200) < 0.01)
    assert.ok(Math.abs(afterPan.cy - beforePan.cy - 80) < 0.01)
    await viewer.getByLabel('Fit content').click()
    const fitted = await bounds(shared)
    const viewport = await bounds(viewer.locator('.workspace'))
    assert.equal(fitted.cx, viewport.cx)
    assert.equal(fitted.cy, viewport.cy)
    const touch = await viewer.context().newCDPSession(viewer)
    const fingers = (radius: number) =>
      [-radius, radius].map((dx) => ({ x: Math.round(start.cx) + dx, y: Math.round(start.cy) }))
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(140) })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(210) })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await viewer.getByText('150%', { exact: true }).waitFor()
    await touch.detach()
    assert.deepEqual(await read(), [expected])

    await editor.reload()
    await status(editor, 'Live')
    const reopened = await bounds(note)
    assert.equal(reopened.width, expected.w)
    assert.equal(reopened.height, expected.h)
    assert.equal(reopened.cx - start.cx, 40)
    assert.equal(reopened.cy - start.cy, 15)
    // Preserve browser typing and cancel a resize before the pointer is released.
    await note.locator('textarea').focus()
    await editor.keyboard.press('ArrowLeft')
    assert.equal((await bounds(note)).cx, reopened.cx)
    await editor.keyboard.press('Escape')
    await editor.keyboard.down('Space')
    await drag(editor, editor.locator('.workspace'), 50, 40)
    await editor.keyboard.up('Space')
    assert.equal((await bounds(note)).cx, reopened.cx + 50)
    await editor.getByLabel('Fit content').click()
    await grip.click()
    await drag(editor, editor.locator('[data-corner=ne]'), 70, -30, true)
    assert.deepEqual(await read(), [expected])
    await editor.getByLabel('Zoom out').click()
    await drag(editor, grip, -40, 32)
    await drag(editor, editor.locator('[data-corner=nw]'), -16, -8)
    await status(editor, 'Live')
    const saved = { ...expected, x: -20, y: 50, w: expected.w + 20, h: expected.h + 10 }
    assert.deepEqual(await read(), [saved])

    // A second creator used the same coordinates. Cycle the stack without changing storage.
    const { x, y, w, h } = saved
    const result = await fetch(path, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
      body: JSON.stringify({ type: 'sticky', x, y, w, h, text: 'Second' }),
    })
    assert.equal(result.status, 200)
    await editor.locator('.cycle').last().waitFor()
    const active = editor.locator('[data-selected=true]')
    const first = await active.getAttribute('data-note')
    await active.locator('.cycle').click()
    assert.notEqual(await active.getAttribute('data-note'), first)
    const stacked = await read()
    await editor.keyboard.press('ArrowUp')
    await status(editor, 'Live')
    assert.equal((await read()).filter((n) => n.y === 45).length, 1)
    await editor.keyboard.press('ArrowDown')
    await status(editor, 'Live')
    assert.deepEqual(await read(), stacked)
    await editor.mouse.move(start.cx - 230, start.cy - 180)
    await editor.mouse.down()
    await editor.mouse.move(start.cx + 210, start.cy + 170)
    await editor.mouse.up()
    assert.equal(await active.count(), 2)
    await editor.keyboard.press('ArrowRight')
    await status(editor, 'Live')
    const moved = stacked.map((n) => ({ ...n, x: n.x + 5 }))
    assert.deepEqual(await read(), moved)
    await viewer.reload()
    await status(viewer, 'Live')
    assert.equal(await viewer.locator('[data-x="-15"][data-y="50"]').count(), 2)
    assert.equal(await viewer.locator('[data-selected=true]').count(), 0)
    // Losing capture midway through a group move must discard every preview.
    const topGrip = editor.locator('.grip').last()
    const position = await bounds(topGrip)
    await editor.mouse.move(position.cx, position.cy)
    await editor.mouse.down()
    await editor.mouse.move(position.cx + 45, position.cy + 30)
    await editor.locator('.workspace').dispatchEvent('pointercancel', { pointerId: 1 })
    await editor.mouse.up()
    assert.deepEqual(await read(), moved)
    assert.equal(await editor.locator('[data-x="-15"][data-y="50"]').count(), 2)
  } finally {
    await browser.close()
  }
}

test('canvas gestures persist board coordinates and keep navigation local', () =>
  withStorage(async ({ url }) => {
    await withServers(url(), exercise)
  }))

import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, type Page, type Locator } from 'playwright'
import { demoSession } from '../packages/shared/src/index.js'
import { boardObject } from '../packages/crdt/src/index.js'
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
      return boardObject.array().parse(body.objects)
    }

    const peer = await browser.newPage()
    peer.setDefaultTimeout(7000)
    await peer.goto(url + '/?role=editor')
    await status(peer, 'Live')
    const surface = editor.locator('.workspace')
    const center = await bounds(surface)
    const button = (name: string) => editor.getByRole('button', { name, exact: true })
    function object(type: string) {
      return editor.locator('[data-type="' + type + '"]')
    }
    async function draw(label: string, type: string, x: number, y: number, w: number, h: number) {
      if (type === 'rect') {
        await surface.focus()
        await editor.keyboard.press('r')
        assert.equal(await button(label).getAttribute('aria-pressed'), 'true')
      } else await button(label).click()
      await editor.mouse.move(center.cx + x, center.cy + y)
      await editor.mouse.down()
      await editor.mouse.move(center.cx + x + w, center.cy + y + h, { steps: 4 })
      await editor.mouse.up()
      await object(type).waitFor()
      await status(editor, 'Live')
    }
    await editor.locator('.add-note').click()
    await object('sticky').waitFor()
    await object('sticky').locator('textarea').fill('Sticky label')
    await status(editor, 'Live')
    await draw('Text', 'text', -100, -218, 220, 80)
    await object('text').locator('textarea').fill('Direct label')
    await status(editor, 'Live')
    await draw('Rectangle', 'rect', -420, -85, 180, 146)
    await draw('Ellipse', 'ellipse', 230, -70, 192, 154)
    const rect = object('rect')
    const ellipse = object('ellipse')
    await rect.locator('.grip').click()
    await drag(editor, rect.locator('[data-corner=se]'), 40, 15)
    await status(editor, 'Live')
    assert.equal((await bounds(rect)).width, 220)
    await ellipse.locator('.grip').click()
    await drag(editor, ellipse.locator('[data-corner=nw]'), -12, -10)
    await status(editor, 'Live')
    assert.equal((await bounds(ellipse)).height, 164)
    await button('Connector').click()
    await rect.click()
    await ellipse.click()
    const line = object('connector')
    await line.waitFor()
    const start = await line.locator('.wire').getAttribute('x1')
    await draw('Frame', 'frame', -480, -162, 320, 344)
    const frame = object('frame')
    const before = await read()
    const get = (type: string) => {
      const found = before.find((n) => n.type === type)
      assert.ok(found)
      return found
    }
    assert.equal(before.length, 6)
    assert.equal(get('rect').w, 220)
    assert.equal(get('ellipse').h, 164)
    const bad = await fetch(path, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'connector',
        x: 0,
        y: 0,
        w: 110,
        h: 180,
        text: '',
        from: get('rect').id,
        to: randomUUID(),
      }),
    })
    assert.equal(bad.status, 400)
    assert.deepEqual(await read(), before)
    assert.equal(get('connector').from, get('rect').id)
    assert.equal(get('connector').to, get('ellipse').id)
    await peer.context().setOffline(true)
    await status(peer, 'Offline')
    await drag(editor, frame.locator('.grip'), 45, 38)
    await status(editor, 'Live')
    await peer.locator('[data-type="rect"] textarea').fill('Peer change')
    await peer.context().setOffline(false)
    await status(peer, 'Live')
    await peer.locator('[data-type="rect"][data-x="' + (get('rect').x + 45) + '"]').waitFor()
    assert.notEqual(await line.locator('.wire').getAttribute('x1'), start)
    assert.equal((await read()).find((n) => n.type === 'frame')?.x, get('frame').x + 45)
    await editor.waitForFunction(
      () =>
        document.querySelector<HTMLTextAreaElement>('[data-type="rect"] textarea')?.value ===
        'Peer change',
    )
    // An independently authored text update must survive both directions.
    await editor.keyboard.press('Control+z')
    await status(editor, 'Live')
    const restored = before.map((n) => (n.type === 'rect' ? { ...n, text: 'Peer change' } : n))
    assert.deepEqual(await read(), restored)
    await editor.keyboard.press('Control+Shift+z')
    await status(editor, 'Live')
    const moved = await read()
    for (const item of moved) {
      if (item.type === 'frame' || item.type === 'rect') assert.equal(item.x, get(item.type).x + 45)
      if (item.type === 'rect') assert.equal(item.text, 'Peer change')
    }
    await peer.reload()
    await status(peer, 'Live')
    await peer.locator('[data-type="frame"]').waitFor()
    assert.equal(await peer.locator('[data-type="rect"] textarea').inputValue(), 'Peer change')
    await editor.reload()
    await status(editor, 'Live')
    await rect.waitFor()
    assert.equal(await editor.locator('[data-note]').count(), 6)
    assert.equal(await object('sticky').locator('textarea').inputValue(), 'Sticky label')
    assert.equal(await rect.locator('textarea').inputValue(), 'Peer change')
    assert.equal(await object('text').locator('textarea').inputValue(), 'Direct label')
    assert.deepEqual(await read(), moved)
    await editor.locator('.add-note').click()
    await editor.locator('[data-type="sticky"]').nth(1).waitFor()
    await button('Undo').click()
    await status(editor, 'Live')
    assert.deepEqual(await read(), moved)
    await button('Redo').click()
    await status(editor, 'Live')
    assert.equal((await read()).length, 7)
    assert.equal(await viewer.locator('.drawing-tools').count(), 0)
    await peer.close()
  } finally {
    await browser.close()
  }
}

test('six drawing tools and personal history preserve a second editor’s changes', () =>
  withStorage(async ({ url }) => {
    await withServers(url(), exercise)
  }))

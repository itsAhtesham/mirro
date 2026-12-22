import assert from 'node:assert/strict'
import type { Page } from 'playwright'
import { textLimit, type Note } from '../packages/crdt/src/index.js'
import type { Database } from '../packages/database/src/index.js'

export async function status(page: Page, value: string) {
  await page.locator(`[data-status="${value}"]`).waitFor({ timeout: 12000 })
}

async function waitForText(page: Page, text: string) {
  await page.waitForFunction((value) => document.querySelector('textarea')?.value === value, text, {
    timeout: 6000,
  })
  await status(page, 'Live')
}

export async function checkSelection(a: Page, b: Page) {
  const editor = b.getByRole('textbox')
  await a.getByRole('textbox').fill('Plan release')
  await waitForText(b, 'Plan release')
  await editor.focus()
  await editor.evaluate((input) => {
    if (input instanceof HTMLTextAreaElement) input.setSelectionRange(5, 5)
  })
  await a.getByRole('textbox').fill('Plan release today')
  await waitForText(b, 'Plan release today')
  await b.keyboard.type('the ')
  await waitForText(a, 'Plan the release today')
  await editor.evaluate((input) => {
    if (input instanceof HTMLTextAreaElement) input.setSelectionRange(9, 16, 'backward')
  })
  await a.getByRole('textbox').fill('We Plan the release today')
  await waitForText(b, 'We Plan the release today')
  assert.deepEqual(
    await editor.evaluate((input) => {
      if (input instanceof HTMLTextAreaElement)
        return [input.selectionStart, input.selectionEnd, input.selectionDirection]
    }),
    [12, 19, 'backward'],
  )
}

export async function checkOverflow(online: Page, offline: Page, read: () => Promise<Note[]>) {
  const base = 'a'.repeat(textLimit - 1)
  await online.getByRole('textbox').fill(base)
  await waitForText(offline, base)
  await offline.context().setOffline(true)
  await status(offline, 'Offline')
  await offline.getByRole('textbox').fill(base + 'B')
  await online.getByRole('textbox').fill('A' + base)
  await status(online, 'Live')
  await offline.context().setOffline(false)
  await Promise.all([waitForText(online, 'A' + base + 'B'), waitForText(offline, 'A' + base + 'B')])
  assert.equal((await read())[0]?.text, 'A' + base + 'B')
  await offline.getByRole('textbox').fill('Short again')
  await waitForText(online, 'Short again')
}

export async function checkPendingRestart(a: Page, b: Page, restart: () => Promise<void>) {
  await b.context().setOffline(true)
  await status(b, 'Offline')
  await b.getByRole('textbox').fill('Monday')
  await b.getByRole('textbox').press('End')
  await b.keyboard.type(' agenda')
  assert.match(await b.locator('output').innerText(), /8 pending/)
  await restart()
  await b.context().setOffline(false)
  await Promise.all([waitForText(a, 'Monday agenda'), waitForText(b, 'Monday agenda')])
}

export async function checkTemporaryFailure(a: Page, b: Page, db: Database) {
  // Reject new appends only, leaving existing rows and login queries available.
  await db.execute(
    'ALTER TABLE board_updates ADD CONSTRAINT simulate_outage CHECK (false) NOT VALID',
  )
  try {
    await b.getByRole('textbox').fill('Retry this')
    await status(b, 'Offline')
    assert.equal(await a.getByRole('textbox').inputValue(), 'Monday agenda')
    assert.match(await b.locator('output').innerText(), /1 pending/)
  } finally {
    await db.execute('ALTER TABLE board_updates DROP CONSTRAINT simulate_outage')
  }
  await Promise.all([waitForText(a, 'Retry this'), waitForText(b, 'Retry this')])
}

export async function checkLostResponse(page: Page, read: () => Promise<Note[]>) {
  const requests: { key: string | undefined; body: string | null }[] = []
  await page.route(
    '**/objects',
    async (route) => {
      const request = route.request()
      requests.push({ key: request.headers()['idempotency-key'], body: request.postData() })
      if (requests.length === 1) {
        const result = await route.fetch()
        assert.equal(result.status(), 200)
        await route.abort('failed')
      } else await route.continue()
    },
    { times: 2 },
  )
  const add = page.getByRole('button', { name: 'Sticky note' })
  await add.click()
  await page.getByRole('button', { name: 'Retry note' }).click()
  await add.waitFor()
  assert.equal(requests.length, 2)
  assert.ok(requests[0]?.key)
  assert.deepEqual(requests[0], requests[1])
  assert.equal((await read()).length, 2)
}

export async function checkRestReplay(
  path: string,
  getToken: () => Promise<string>,
  restart: () => Promise<void>,
  read: () => Promise<Note[]>,
  head: () => Promise<number>,
) {
  const id = 'AbCdEfAB-1234-4aBC-aBcD-ABCDEFABCDEF'
  const patchId = 'BAABCDEF-1234-4ABC-ABCD-ABCDEFABCDEF'
  const original = { type: 'sticky', x: 10, y: 10, w: 150, h: 150, text: 'नमस्ते 🧑🏽‍💻' }
  const changes = { text: '你好 cafe\u0301 🧑🏽‍💻' }
  async function send(key: string, body: unknown, object?: string) {
    return fetch(object ? path + '/' + object : path, {
      method: object ? 'PATCH' : 'POST',
      headers: {
        authorization: 'Bearer ' + (await getToken()),
        'content-type': 'application/json',
        'idempotency-key': key,
      },
      body: JSON.stringify(body),
    })
  }
  const before = await head()
  assert.equal((await send(id, { ...original, text: 'A\ud800B' })).status, 400)
  assert.equal((await send(id.toUpperCase(), original)).status, 200)
  assert.equal((await send(id, original)).status, 200)
  assert.equal((await send(patchId, { text: 'A\udc00B' }, id)).status, 400)
  assert.equal((await send(patchId, changes, id.toUpperCase())).status, 200)
  const expected = await read()
  assert.deepEqual(
    expected.find((n) => n.id === id.toLowerCase()),
    { ...original, ...changes, id: id.toLowerCase() },
  )
  await restart()
  assert.equal((await send(id.toLowerCase(), original)).status, 200)
  assert.equal((await send(id.toUpperCase(), original)).status, 200)
  assert.equal((await send(patchId.toLowerCase(), changes, id)).status, 200)
  assert.equal((await send(patchId, { text: 'different' }, id)).status, 409)
  assert.deepEqual(await read(), expected)
  assert.equal(await head(), before + 2)
}

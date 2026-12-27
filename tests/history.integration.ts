import { checkRecovery } from '../apps/sync/test/recovery.js'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, type Page } from 'playwright'
import { connectDatabase, loadHistory, type Database } from '../packages/database/src/index.js'
import { resourceId, type AccountSession } from '../packages/shared/src/index.js'
import { boardObject, versionSummary } from '../packages/crdt/src/index.js'
import { withStorage } from './storage-fixture.js'
import { withServers } from './board-servers.js'
import { button, createProject, live, note, register } from './workspace-browser.js'

async function scenario(origin: string, db: Database, restart: () => Promise<void>) {
  const browser = await chromium.launch({ channel: process.env.CI ? 'chromium' : 'chrome' })
  try {
    const owner = await register(browser, origin, 'owner')
    const editorLink = await createProject(owner.page)
    const id = resourceId.parse(new URL(owner.page.url()).hash.slice(7))
    const board = '/boards/' + id
    type Client = { session: AccountSession }
    async function request(
      actor: Client,
      path: string,
      method = 'GET',
      body?: unknown,
      expected = 200,
    ) {
      const response = await fetch(origin + '/api' + path, {
        method,
        headers: {
          authorization: 'Bearer ' + actor.session.token,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(8000),
      })
      assert.equal(response.status, expected, method + ' ' + path + ' returned ' + response.status)
      return response
    }

    const versions = board + '/versions'
    const editor = await register(browser, editorLink, 'editor')
    const a = owner.page,
      b = editor.page
    await button(b, 'Accept invitation').click()
    await live(b, 'editor')
    async function offline(page: Page) {
      await page.locator('html[data-offline-ready=true]').waitFor({ state: 'attached' })
      await page.context().setOffline(true)
      await page.locator('[data-status="Offline"][data-cached=true]').waitFor()
    }
    async function reload(page: Page, value: string) {
      await page.locator('[data-status="Offline"][data-cached=true]').waitFor()
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.locator('[data-status="Offline"]').waitFor()
      assert.equal(await note(page).inputValue(), value)
    }
    const text = async (page: Page, value: string) =>
      page.waitForFunction((value) => document.querySelector('textarea')?.value === value, value)
    for (const reverse of [false, true]) {
      const start = await note(a).inputValue()
      await Promise.all([offline(a), offline(b)])
      await note(a).fill('X' + start)
      await note(b).fill(start + 'Y')
      await Promise.all([reload(a, 'X' + start), reload(b, start + 'Y')])
      const [first, second] = reverse ? ([b, a] as const) : ([a, b] as const)
      await first.context().setOffline(false)
      await live(first, reverse ? 'editor' : 'owner')
      await second.context().setOffline(false)
      await live(second, reverse ? 'owner' : 'editor')
      await Promise.all([text(a, 'X' + start + 'Y'), text(b, 'X' + start + 'Y')])
    }
    await request(editor, versions, 'POST', { label: ' ' }, 400)
    await button(a, 'Versions').click()
    await a.getByLabel('Version name').fill('Checkpoint')
    await button(a, 'Save version').click()
    await button(a, 'Checkpoint').click()
    await a.getByText('XXStartYY', { exact: true }).waitFor()
    await button(a, 'Close').click()
    const [saved] = versionSummary
      .array()
      .parse((await (await request(owner, versions)).json()).versions)
    assert.ok(saved)
    const restore = versions + '/' + saved.id + '/restore'
    await request(editor, restore, 'POST', undefined, 403)
    await request(
      owner,
      '/boards/' + owner.session.board + '/versions/' + saved.id,
      'GET',
      undefined,
      404,
    )
    await offline(b)
    await note(b).fill('Stale local change')
    await reload(b, 'Stale local change')
    await note(a).fill('Keep this backup')
    await live(a, 'owner')
    await button(a, 'Versions').click()
    await button(a, 'Checkpoint').click()
    a.once('dialog', (dialog) => void dialog.accept())
    await button(a, 'Restore version').click()
    await text(a, 'XXStartYY')
    await live(a, 'owner')
    const stale = await fetch(origin + '/api' + board + '/objects', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + editor.session.token,
        'content-type': 'application/json',
        'x-board-generation': '1',
      },
      body: JSON.stringify({ type: 'sticky', x: 0, y: 0, w: 150, h: 150, text: 'Old request' }),
    })
    assert.equal(stale.status, 409)
    await b.context().setOffline(false)
    await live(b, 'editor')
    assert.equal(await note(b).inputValue(), 'XXStartYY')
    await b.getByText('Unsaved draft', { exact: false }).click()
    assert.equal(await b.getByLabel('Unsaved draft').inputValue(), 'Stale local change')
    await b.locator('[data-status="Live"][data-cached=true]').waitFor()
    await b.reload()
    await live(b, 'editor')
    await b.getByText('Unsaved draft', { exact: false }).click()
    assert.equal(await b.getByLabel('Unsaved draft').inputValue(), 'Stale local change')
    const [backup] = versionSummary
      .array()
      .parse((await (await request(owner, versions)).json()).versions)
    assert.ok(backup)
    assert.equal(backup.label, 'Before restore')
    const preview = await request(owner, versions + '/' + backup.id)
    const backupBody: unknown = await preview.json()
    assert.ok(backupBody && typeof backupBody === 'object' && 'objects' in backupBody)
    const backupObjects = boardObject.array().parse(backupBody.objects)
    assert.equal(backupObjects[0]?.text, 'Keep this backup')
    await restart()
    await live(a, 'owner')
    await a.reload()
    await live(a, 'owner')
    assert.equal(await note(a).inputValue(), 'XXStartYY')
    assert.equal((await loadHistory(db, id)).board.generation, 2)
  } finally {
    await browser.close()
  }
}
test('offline reload in both reconnect orders, version restore and stale draft recovery', () =>
  withStorage(async ({ url, restart, restoreBackup }) => {
    await checkRecovery(url, restart, restoreBackup)
    const database = url()
    const storage = connectDatabase(database)
    try {
      await withServers(
        database,
        (origin, restart) => scenario(origin, storage.db, restart),
        'accounts',
      )
    } finally {
      await storage.close()
    }
  }))

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { evaluationSession, resourceId } from '../packages/shared/src/index.js'
import { boardObject } from '../packages/crdt/src/index.js'
import { button, createProject, register } from './workspace-browser.js'
import { withStorage } from './storage-fixture.js'

async function freePort() {
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const address = listener.address()
  listener.close()
  await once(listener, 'close')
  assert.ok(address && typeof address !== 'string')
  return address.port
}

async function run(origin: string) {
  const browser = await chromium.launch({ channel: process.env.CI ? 'chromium' : 'chrome' })
  try {
    for (let i = 0; i < 100; i++) {
      if (
        await fetch(origin + '/health').then(
          (r) => r.ok,
          () => false,
        )
      )
        break
      await delay(200)
    }
    assert.ok((await fetch(origin + '/health')).ok)
    const response = await fetch(origin + '/api/eval/session', { method: 'POST' })
    assert.equal(response.status, 200)
    const session = evaluationSession.parse(await response.json())
    const page = await browser.newPage()
    page.setDefaultTimeout(12000)
    await page.goto(origin + '/#eval/' + session.board_id)
    await page.locator('input[name="token"]').fill(session.editor_token)
    await page.locator('form button').click()
    await page.locator('[data-status=Live]').waitFor()
    const url = origin + '/api/boards/' + session.board_id + '/objects'
    const create = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + session.owner_token,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        type: 'sticky',
        x: 0,
        y: 0,
        w: 190,
        h: 160,
        text: 'Package smoke test',
      }),
    })
    assert.equal(create.status, 200)
    const body: unknown = await create.json()
    assert.ok(body && typeof body === 'object' && 'id' in body)
    const id = resourceId.parse(body.id)
    const input = page.locator('[data-note="' + id + '"] textarea')
    assert.equal(await input.inputValue(), 'Package smoke test')
    await input.fill('Browser edit')
    await page.locator('[data-status=Live]').waitFor()
    const result = await fetch(url, {
      headers: { authorization: 'Bearer ' + session.viewer_token },
    })
    assert.equal(result.status, 200)
    const objects: unknown = await result.json()
    assert.ok(objects && typeof objects === 'object' && 'objects' in objects)
    assert.equal(boardObject.array().parse(objects.objects)[0]?.text, 'Browser edit')
    // This container receives no provider secret. A terminal credential error
    // proves the web, API, sync, SQL queue and packaged consumer are wired together.
    const account = await register(browser, origin, 'ImageQA')
    await createProject(account.page)
    await button(account.page, 'AI facilitator').click()
    await button(account.page, 'Summarize board').click()
    await account.page
      .locator('[data-stage="failed"]')
      .filter({ hasText: 'Set the provider' })
      .waitFor({ timeout: 15000 })
  } finally {
    await browser.close()
  }
}

test(
  'Railway image serves the built client, real HTTP and WebSocket edits on one port',
  { timeout: 160000 },
  () =>
    withStorage(async ({ url, network }) => {
      const address = new URL(url())
      address.host = 'postgres'
      address.port = '5432'
      const port = await freePort()
      const origin = 'http://127.0.0.1:' + port
      const env = {
        ...process.env,
        PUBLIC_ORIGIN: origin,
        DATABASE_URL: address.href,
        EVAL_ENABLED: 'true',
      }
      const id = execFileSync(
        'docker',
        [
          'run',
          '--detach',
          '--network',
          network,
          '--publish',
          '127.0.0.1:' + port + ':8080',
          '--memory=512m',
          '--cpus=1',
          '-e',
          'PUBLIC_ORIGIN',
          '-e',
          'DATABASE_URL',
          '-e',
          'EVAL_ENABLED',
          'board-railway-local:qa',
        ],
        { env, encoding: 'utf8' },
      ).trim()
      try {
        await run(origin)
      } finally {
        execFileSync('docker', ['rm', '-f', id], { stdio: 'ignore' })
      }
    }),
)

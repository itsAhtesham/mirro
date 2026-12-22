import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { exerciseSocket } from '../apps/sync/test/auth-socket.js'
import { accountSession } from '../packages/shared/src/index.js'
import { connectDatabase, loadHistory, type Database } from '../packages/database/src/index.js'
import {
  expireSession,
  verifyStorage,
  logoutDuringWrite,
} from '../packages/database/test/sessions.js'
import { withStorage } from './storage-fixture.js'
import { withServers } from './board-servers.js'

async function checkTransports(origin: string, db: Database, restart: () => Promise<void>) {
  const password = randomUUID() + '🌻'
  const email = 'tester@example.com'
  const registration = { email, password, displayName: 'Tester' }
  const request = (path: string, method: string, body?: unknown, token?: string) =>
    fetch(origin + '/api/' + path, {
      method,
      headers: {
        ...(token ? { authorization: 'Bearer ' + token } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(8000),
    })
  const register = (input: unknown) => request('auth/register', 'POST', input)
  const login = (email: string, password: string) =>
    request('auth/login', 'POST', { email, password })
  const me = (token?: string) => request('auth/me', 'GET', undefined, token)
  const logout = (token: string) => request('auth/logout', 'POST', undefined, token)
  assert.equal((await request('demo/session', 'POST', 'owner')).status, 404)
  assert.equal((await register({ ...registration, displayName: '   ' })).status, 400)
  assert.equal((await register({ ...registration, password: 'short' })).status, 400)
  assert.equal((await register({ ...registration, role: 'owner' })).status, 400)
  const attempts = await Promise.all([
    register(registration),
    register({ ...registration, email: ' TESTER@example.com ' }),
  ])
  assert.deepEqual(attempts.map((r) => r.status).sort(), [201, 409])
  const created = attempts.find((r) => r.status === 201)
  assert.ok(created)
  assert.equal(created.headers.get('cache-control'), 'no-store')
  const first = accountSession.parse(await created.json())
  assert.equal(first.user.email, email)
  await verifyStorage(db, first.user.id, first.token)
  const invalid = await login(email, randomUUID())
  assert.equal(invalid.status, 401)
  const reason = await invalid.text()
  for (const other of ['missing@example.com', 'owner.1@mirro.invalid']) {
    const denied = await login(other, password)
    assert.equal(denied.status, 401)
    assert.equal(await denied.text(), reason)
  }
  const second = accountSession.parse(await (await login(email.toUpperCase(), password)).json())
  assert.ok(second.token !== first.token)
  assert.equal(first.board, second.board)
  const other = accountSession.parse(
    await (await register({ ...registration, email: 'someone@example.com' })).json(),
  )
  assert.notEqual(first.board, other.board)
  const objects = 'boards/' + first.board + '/objects'
  const note = { type: 'sticky', text: 'keep', x: 0, y: 0, w: 200, h: 200 }
  const write = (token?: string) => request(objects, 'POST', note, token)
  const head = async () => (await loadHistory(db, first.board)).board.head
  for (const token of [undefined, 'invalid', '0'.repeat(64)]) {
    assert.equal((await me(token)).status, 401)
    assert.equal((await write(token)).status, 401)
    await exerciseSocket(
      origin,
      first.board,
      token,
      token?.length === 64 ? 'UNAUTHORIZED' : 'INVALID_MESSAGE',
    )
  }
  assert.equal((await write(other.token)).status, 403)
  assert.equal((await request(objects, 'GET', undefined, other.token)).status, 403)
  await exerciseSocket(origin, first.board, other.token, 'BOARD_EDIT_DENIED')
  assert.equal((await me(first.token)).status, 200)
  assert.equal((await write(first.token)).status, 200)
  await restart()
  await exerciseSocket(origin, first.board, first.token, 'UNAUTHORIZED', async () => {
    await logoutDuringWrite(
      db,
      first.board,
      () => write(first.token),
      () => logout(first.token),
    )
  })
  assert.equal((await me(first.token)).status, 401)
  assert.equal((await write(first.token)).status, 401)
  await exerciseSocket(origin, first.board, first.token, 'UNAUTHORIZED')
  assert.equal((await me(second.token)).status, 200)
  await exerciseSocket(origin, first.board, second.token, 'UNAUTHORIZED', () =>
    expireSession(db, second.token),
  )
  assert.equal((await me(second.token)).status, 401)
  assert.equal((await write(second.token)).status, 401)
  await exerciseSocket(origin, first.board, second.token, 'UNAUTHORIZED')
  assert.equal(await head(), 1)
}

async function checkBrowser(origin: string) {
  const browser = await chromium.launch({ channel: process.env.CI ? 'chromium' : 'chrome' })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    const password = randomUUID()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const credentials = async () => {
      await page.getByLabel('Email').fill('person@example.com')
      await page.getByLabel('Password').fill(password)
    }
    await page.goto(origin + '/?role=owner')
    await button('Create account').click()
    await page.getByLabel('Display name').fill('Riya')
    await credentials()
    await button('Create account').click()
    await page.getByRole('button', { name: 'Sticky note' }).click()
    await page.getByRole('textbox', { name: 'Sticky note' }).fill('Private board')
    await page.locator('[data-status="Live"]').waitFor()
    await button('Sign out').click()
    await button('Sign in').waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await credentials()
    await button('Sign in').click()
    await page.getByRole('textbox', { name: 'Sticky note' }).waitFor()
    assert.equal(
      await page.getByRole('textbox', { name: 'Sticky note' }).inputValue(),
      'Private board',
    )
    await button('Sign out').click()
    await button('Sign in').waitFor()
  } finally {
    await browser.close()
  }
}

test('account isolation, expiry and logout protect real HTTP and connected socket edits', () =>
  withStorage(async ({ url }) => {
    const database = url()
    const storage = connectDatabase(database)
    try {
      await withServers(
        database,
        async (origin, restart) => {
          await checkTransports(origin, storage.db, restart)
          await checkBrowser(origin)
          // Throttle malformed credentials as well as requests that reach Argon2.
          let status = 0
          for (let i = 0; i < 21 && status !== 429; i++) {
            status = (
              await fetch(origin + '/api/auth/login', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: '{}',
              })
            ).status
          }
          assert.equal(status, 429)
        },
        'accounts',
      )
    } finally {
      await storage.close()
    }
  }))

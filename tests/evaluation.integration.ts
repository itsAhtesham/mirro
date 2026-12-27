import { checkReadOnlySocket, exerciseSocket } from '../apps/sync/test/auth-socket.js'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { chromium, type Page, type Browser } from 'playwright'
import {
  accountSession,
  issuedLink,
  evaluationSession,
  type EvaluationSession as Session,
  resourceId,
} from '../packages/shared/src/index.js'
import { boardObject } from '../packages/crdt/src/index.js'
import { withStorage } from './storage-fixture.js'
import { withServers } from './board-servers.js'
import { status } from './board-hardening.js'

const payload = { type: 'sticky', x: 0, y: 0, w: 160, h: 140, text: 'Shared' }

// Exercise the same IP keying used by the actual registration and login handlers.
async function limitCheck(url: string, endpoint: string) {
  async function attempt(ip: string) {
    return (
      await fetch(url + '/api/auth/' + endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
        body: '{}',
      })
    ).status
  }
  const started = performance.now()
  for (let n = 0; n < 20; n++) assert.equal(await attempt('192.0.2.24'), 400)
  assert.equal(await attempt('192.0.2.24'), 429)
  assert.equal(await attempt('192.0.2.25'), 400)
  const wait = Math.max(0, 61000 - (performance.now() - started))
  await new Promise((resolve) => setTimeout(resolve, wait))
  assert.equal(await attempt('192.0.2.24'), 400)
}
async function session(url: string, emptyJson = false) {
  const response = await fetch(url + '/api/eval/session', {
    method: 'POST',
    headers: emptyJson ? { 'content-type': 'application/json' } : {},
  })
  assert.equal(response.status, 200, response.statusText)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const input = evaluationSession.parse(await response.json())
  assert.equal(new Set(Object.values(input)).size, 5)
  return input
}

function parseId(value: unknown) {
  assert.ok(value && typeof value === 'object' && 'id' in value)
  assert.deepEqual(Object.keys(value), ['id'])
  return resourceId.parse(value.id)
}
function api(url: string, board: string) {
  const path = url + '/api/boards/' + board + '/objects'
  function request(token: string, method = 'GET', input?: unknown, id = '') {
    const headers = new Headers()
    if (token) headers.set('authorization', 'Bearer ' + token)
    if (input !== undefined) headers.set('content-type', 'application/json')
    return fetch(path + (id ? '/' + id : ''), {
      method,
      headers,
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    })
  }
  async function read(token: string) {
    const res = await request(token)
    assert.equal(res.status, 200)
    const body: unknown = await res.json()
    assert.ok(body && typeof body === 'object' && 'objects' in body)
    return boardObject.array().parse(body.objects)
  }
  async function add(token: string, data: unknown) {
    const res = await request(token, 'POST', data)
    assert.equal(res.status, 200)
    return parseId(await res.json())
  }
  return { read, request, add }
}

async function verifyContract(url: string, a: Session, b: Session) {
  assert.notEqual(a.board_id, b.board_id)
  const { read, request, add } = api(url, a.board_id)
  assert.equal(
    (
      await fetch(url + '/api/eval/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{',
      })
    ).status,
    400,
  )
  const roles = [a.owner_token, a.editor_token, a.commenter_token, a.viewer_token]
  for (const token of roles) assert.deepEqual(await read(token), [])
  assert.equal(
    (
      await fetch(url + '/api/boards/' + a.board_id + '/members/' + randomUUID(), {
        method: 'PATCH',
        headers: { authorization: 'Bearer ' + a.owner_token, 'content-type': 'application/json' },
        body: JSON.stringify({ role: 'editor' }),
      })
    ).status,
    403,
  )
  for (const token of ['', 'wrong', a.editor_token.slice(5)])
    assert.equal((await request(token)).status, 401)
  assert.equal((await request(b.owner_token)).status, 403)
  assert.equal((await request(b.editor_token, 'POST', payload)).status, 403)
  await exerciseSocket(url, a.board_id, b.viewer_token, 'BOARD_EDIT_DENIED')
  assert.equal(
    (await fetch(url + '/api/auth/me', { headers: { authorization: 'Bearer ' + a.owner_token } }))
      .status,
    401,
  )
  const types = ['sticky', 'rect', 'ellipse', 'text', 'connector', 'frame']
  const created = await Promise.all(
    types.map(async (type, i) => {
      const input = { ...payload, type, x: i * 175 - 420, y: -195 }
      const id = await add(i % 2 ? a.editor_token : a.owner_token, input)
      return { ...input, id }
    }),
  )
  const first = created[0]
  assert.ok(first)
  for (const token of [a.commenter_token, a.viewer_token]) {
    assert.equal((await request(token, 'POST', payload)).status, 403)
    assert.equal((await request(token, 'PATCH', { x: 909 }, first.id)).status, 403)
  }
  assert.equal((await request(b.owner_token, 'PATCH', { x: 109 }, first.id)).status, 403)
  assert.deepEqual(await api(url, b.board_id).read(b.owner_token), [])
  const sorted = created.sort((a, b) => a.id.localeCompare(b.id))
  assert.deepEqual(await read(a.viewer_token), sorted)
  await Promise.all(
    sorted.map(async (n, i) => {
      const res = await request(
        i % 2 ? a.owner_token : a.editor_token,
        'PATCH',
        { text: 'Label ' + i },
        n.id,
      )
      assert.equal(res.status, 200)
    }),
  )
  assert.deepEqual(
    await read(a.commenter_token),
    sorted.map((n, i) => ({ ...n, text: 'Label ' + i })),
  )

  await checkReadOnlySocket(url, a.board_id, a.viewer_token, 'viewer')
  await checkReadOnlySocket(url, a.board_id, a.commenter_token, 'commenter')
  const browser = await chromium.launch({ channel: process.env.CI ? 'chromium' : 'chrome' })
  try {
    const owner = await open(browser, url, a.board_id, a.owner_token)
    const viewer = await open(browser, url, a.board_id, a.viewer_token)
    const snapshot = await read(a.owner_token)
    const other = await open(browser, url, b.board_id, b.editor_token)

    await viewer.page.mouse.move(386, 268)
    await owner.page.locator('[data-cursor]').filter({ hasText: 'Evaluation viewer' }).waitFor()
    assert.equal(await other.page.locator('[data-peer]').count(), 0)
    assert.equal(await other.page.locator('[data-cursor]').count(), 0)
    await other.page.close()

    await compare(owner.page, snapshot)
    await compare(viewer.page, snapshot)
    await Promise.all(
      snapshot.map(async (note) => {
        const changes = { text: 'Fresh ' + note.type, x: note.x + 17 }
        const response = await request(a.editor_token, 'PATCH', changes, note.id)
        assert.equal(response.status, 200)
      }),
    )
    const changed = await read(a.owner_token)
    const expected = snapshot.map((n) => ({ ...n, text: 'Fresh ' + n.type, x: n.x + 17 }))
    assert.deepEqual(changed, expected)
    await compare(owner.page, expected)
    await compare(viewer.page, expected)
    assert.equal(await viewer.page.locator('.drawing-tools').count(), 0)
    // A client cannot inject someone else's name, even under a valid session.
    await owner.page.evaluate(
      async ({ board, token }) => {
        await new Promise<void>((resolve, reject) => {
          const ws = new WebSocket('ws://' + location.host + '/sync/' + board)
          const timer = setTimeout(() => {
            ws.close()
            reject(new Error('Cursor validation timeout'))
          }, 5000)
          ws.onopen = () => ws.send(JSON.stringify({ kind: 'join', token, presence: true }))
          ws.onmessage = (e) => {
            const data: unknown = JSON.parse(e.data)
            if (!data || typeof data !== 'object' || !('kind' in data)) return
            if (data.kind === 'state')
              ws.send(
                JSON.stringify({
                  kind: 'cursor',
                  id: 'spoofed',
                  name: 'Administrator',
                  point: { x: 2, y: 4 },
                }),
              )
            if (data.kind === 'error' && 'code' in data && data.code === 'INVALID_MESSAGE') {
              clearTimeout(timer)
              ws.close()
              resolve()
            }
          }
        })
      },
      { board: a.board_id, token: a.editor_token },
    )
    await viewer.page.context().setOffline(true)
    await status(viewer.page, 'Offline')
    await owner.page.waitForFunction(() => !document.querySelector('[data-peer]'))
    await viewer.page.context().setOffline(false)
    await status(viewer.page, 'Live')
    await owner.page.locator('[data-peer]').waitFor()
    await compare(viewer.page, expected)

    // Both open replicas must render dimensions below the canvas drawing minimum.
    const small = { ...payload, type: 'text' as const, w: 100, h: 40, text: 'Plan' }
    const id = await add(a.owner_token, small)
    const withText = [...expected, { ...small, id }].sort((left, right) =>
      left.id.localeCompare(right.id),
    )
    for (const client of [owner, viewer]) {
      await compare(client.page, withText)
      const label = client.page.locator('[data-note="' + id + '"] textarea')
      assert.ok(await label.evaluate((el) => el.scrollHeight <= el.clientHeight))
    }
    const size = { w: 64, h: 32 }
    assert.equal((await request(a.editor_token, 'PATCH', size, id)).status, 200)
    const resized = withText.map((note) => (note.id === id ? { ...note, ...size } : note))
    for (const client of [owner, viewer]) await compare(client.page, resized)
    for (const change of [{ w: 0 }, { h: -1 }, { w: 2001 }]) {
      assert.equal((await request(a.owner_token, 'POST', { ...small, ...change })).status, 400)
      assert.equal((await request(a.editor_token, 'PATCH', change, id)).status, 400)
    }
    assert.deepEqual(await read(a.viewer_token), resized)
  } finally {
    await browser.close()
  }
}

async function open(browser: Browser, url: string, id: string, token: string) {
  const page = await browser.newPage()
  page.setDefaultTimeout(20000)
  const start = performance.now()
  await page.goto(url + '/#eval/' + id)
  await page.getByLabel('Board token').fill(token)
  await page.getByRole('button', { name: 'Join board' }).click()
  await status(page, 'Live')
  return { page, time: performance.now() - start }
}

async function compare(page: Page, expected: ReturnType<typeof boardObject.parse>[]) {
  await page.waitForFunction(
    (list) => {
      const elements = Array.from(document.querySelectorAll<HTMLElement>('[data-note]'))
      if (elements.length !== list.length) return false
      return list.every((n) => {
        const element = elements.find((el) => el.dataset.note === n.id)
        if (!element || element.dataset.type !== n.type) return false
        if (n.type === 'connector') {
          const wire = element.querySelector('line')
          return (
            wire &&
            Number(wire.getAttribute('x1')) === n.x - n.w / 2 &&
            Number(wire.getAttribute('y2')) === n.y + n.h / 2 &&
            element.querySelector('text')?.textContent === n.text
          )
        }
        return (
          Number(element.dataset.x) === n.x &&
          Number(element.dataset.y) === n.y &&
          element.offsetWidth === n.w &&
          element.offsetHeight === n.h &&
          element.querySelector('textarea')?.value === n.text
        )
      })
    },
    expected,
    { timeout: 25000 },
  )
  await status(page, 'Live')
}

async function openAccount(browser: Browser, url: string, boardId: string, token: string) {
  const page = await browser.newPage()
  page.setDefaultTimeout(20000)
  await page.context().addCookies([
    {
      url: url + '/api/auth/restore',
      name: 'mirro_session',
      value: token,
      httpOnly: true,
      sameSite: 'Strict',
    },
  ])
  const start = performance.now()
  await page.goto(url + '/#board=' + boardId)
  await status(page, 'Live')
  return { page, time: performance.now() - start }
}

async function provision(url: string, count: number) {
  async function post(path: string, body: unknown, expected: number, token?: string) {
    const headers = new Headers({ 'content-type': 'application/json', origin: url })
    if (token) headers.set('authorization', 'Bearer ' + token)
    const reply = await fetch(url + '/api/' + path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    })
    assert.equal(reply.status, expected, path)
    const data: unknown = await reply.json()
    return data
  }
  async function register(i: number) {
    const tag = randomUUID()
    return accountSession.parse(
      await post(
        'auth/register',
        { displayName: 'Artist ' + i, email: tag + '@example.com', password: tag },
        201,
      ),
    )
  }
  const owner = await register(0)
  const board = owner.board
  assert.ok(board)
  const accounts = [owner]
  for (let i = 1; i <= count; i++) {
    const user = await register(i)
    const role = i === count ? 'viewer' : 'editor'
    const link = issuedLink.parse(
      await post('boards/' + board + '/links', { role }, 201, owner.token),
    )
    await post('invitations/accept', { token: link.token }, 200, user.token)
    accounts.push(user)
  }
  return accounts
}

async function load(url: string, people: number, processes: number, evaluation?: Session) {
  const accounts = evaluation ? [] : await provision(url, people)
  const owner = evaluation?.owner_token ?? accounts[0]?.token
  const boardId = evaluation?.board_id ?? accounts[0]?.board
  const editor = evaluation?.editor_token ?? accounts[1]?.token
  const reader = evaluation?.viewer_token ?? accounts[people]?.token
  assert.ok(owner && boardId && editor && reader)
  const { read, add, request } = api(url, boardId)
  const common = await add(owner, payload)
  const ids = await Promise.all(
    Array.from({ length: people }, (_, i) =>
      add(editor, {
        ...payload,
        x: ((i % 5) - 2) * 200,
        y: Math.floor(i / 5) * 160 - 180,
        text: 'Before ' + i,
      }),
    ),
  )
  const browsers: Browser[] = []
  try {
    for (let i = 0; i < processes; i++) {
      const browser = await chromium.launch({ channel: process.env.CI ? 'chromium' : 'chrome' })
      browsers.push(browser)
    }
    const clients = await Promise.all(
      ids.map((_, i) => {
        const browser = browsers[i % browsers.length]
        assert.ok(browser)
        if (evaluation) return open(browser, url, boardId, i === 0 ? owner : editor)
        const actor = accounts[i]
        assert.ok(actor)
        return openAccount(browser, url, boardId, actor.token)
      }),
    )
    const pages = clients.map((c) => c.page)
    const [first, second] = pages
    assert.ok(first && second)
    const baseline = await read(reader)
    await Promise.all(pages.map((page) => compare(page, baseline)))

    await first.waitForFunction(
      (count) => document.querySelectorAll('[data-peer]').length === count,
      people - 1,
    )
    await first.mouse.move(437, 308)
    const remote = second
      .locator('[data-cursor]')
      .filter({ hasText: evaluation ? 'Evaluation owner' : 'Artist 0' })
    await remote.waitFor()
    const anchor = await remote.boundingBox()
    assert.ok(anchor)
    await second.getByLabel('Zoom in').click()
    await second.waitForFunction(() => !!document.querySelector('[data-cursor]'))
    assert.notEqual((await remote.boundingBox())?.x, anchor.x)
    const start = performance.now()
    const liveIds = await Promise.all(
      ids.map((id, i) =>
        Promise.all([
          pages[i]?.locator('[data-note="' + id + '"] textarea').fill('Tab ' + i),
          add(editor, { ...payload, x: i * 20, y: 240, text: 'During ' + i }),
          request(owner, 'PATCH', { w: 190 + i }, id).then((r) => assert.equal(r.status, 200)),
        ]).then(([, newId]) => newId),
      ),
    )
    const tagged = await read(owner)
    assert.equal(tagged.length, people * 2 + 1)
    for (const [i, id] of ids.entries()) {
      const note = tagged.find((n) => n.id === id)
      assert.ok(note)
      note.text = 'Tab ' + i
      assert.equal(note.w, 190 + i)
      assert.ok(tagged.some((n) => n.id === liveIds[i] && n.text === 'During ' + i))
    }
    await Promise.all(pages.map((page) => compare(page, tagged)))
    assert.deepEqual(await read(reader), tagged)
    const independent = performance.now() - start
    // Dispatch in the same turn. Count every independent insertion without assuming an ordering.
    const same = performance.now()
    await Promise.all(
      pages.map((page, i) =>
        page.locator('[data-note="' + common + '"] textarea').evaluate((node, i) => {
          if (!(node instanceof HTMLTextAreaElement)) throw new Error('No shared input')
          node.focus()
          node.setSelectionRange(node.value.length, node.value.length)
          if (!document.execCommand('insertText', false, '[' + i + ']'))
            throw new Error('Typing failed')
        }, i),
      ),
    )
    // Wait for all unique tags before using the committed state as the comparison baseline.
    await first.waitForFunction(
      ({ common, people }) => {
        const value =
          document.querySelector<HTMLTextAreaElement>('[data-note="' + common + '"] textarea')
            ?.value ?? ''
        return Array.from({ length: people }, (_, i) => '[' + i + ']').every((tag) =>
          value.includes(tag),
        )
      },
      { common, people },
      { timeout: 25000 },
    )
    await Promise.all(pages.map((p) => status(p, 'Live')))
    const final = await read(reader)
    const text = final.find((n) => n.id === common)?.text ?? ''
    for (let i = 0; i < people; i++) assert.equal(text.split('[' + i + ']').length, 2)
    assert.equal(final.length, tagged.length)
    await Promise.all(pages.map((page) => compare(page, final)))
    const shared = performance.now() - same
    const receive = await second.evaluate(() => document.querySelectorAll('[data-peer]').length)
    assert.equal(receive, people - 1)
    if (!evaluation) {
      const revoked = await fetch(url + '/api/auth/logout', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + owner },
      })
      assert.equal(revoked.status, 204)
      await status(first, 'Expired')
    }
    await first.close()
    await second.waitForFunction(
      (count) => document.querySelectorAll('[data-peer]').length === count,
      people - 2,
    )
    assert.equal(await remote.count(), 0)
    const browser = browsers[0]
    assert.ok(browser)
    const reopened = evaluation
      ? await open(browser, url, boardId, reader)
      : await openAccount(browser, url, boardId, reader)
    await compare(reopened.page, final)
    assert.equal(await reopened.page.locator('.drawing-tools').count(), 0)
    console.log(
      JSON.stringify({
        people,
        processes,
        distinctWriters: evaluation ? 2 : people,
        maxJoinMs: Math.round(Math.max(...clients.map((c) => c.time))),
        independentMs: Math.round(independent),
        sameObjectMs: Math.round(shared),
        reopenMs: Math.round(reopened.time),
      }),
    )
  } finally {
    for (const b of browsers) await b.close()
  }
}

test('evaluation gates, authenticated presence, concurrent REST and independent replicas', () =>
  withStorage(async ({ url }) => {
    let token = ''
    let id = ''
    await withServers(
      url(),
      async (address) => {
        const [a, b] = await Promise.all([session(address), session(address, true)])
        id = a.board_id
        token = a.owner_token
        assert.equal(
          (
            await fetch(address + '/api/eval/session', {
              method: 'POST',
              headers: { origin: 'https://example.invalid' },
            })
          ).status,
          403,
        )
        await verifyContract(address, a, b)
        await Promise.all([
          limitCheck(address, 'register'),
          limitCheck(address, 'login'),
          (async () => {
            await load(address, 6, 6, await session(address))
            await load(address, 11, 1)
          })(),
        ])
      },
      'evaluation',
      true,
    )
    await withServers(
      url(),
      async (address) => {
        assert.equal((await fetch(address + '/api/eval/session', { method: 'POST' })).status, 404)
        assert.equal((await api(address, id).request(token)).status, 401)
        await exerciseSocket(address, id, token, 'UNAUTHORIZED')

        // Direct connections must ignore forged forwarding headers.
        for (let i = 0; i <= 20; i++) {
          const reply = await fetch(address + '/api/auth/login', {
            method: 'POST',
            headers: {
              'x-forwarded-for': '198.51.100.' + (i + 1),
              'content-type': 'application/json',
            },
            body: '{}',
          })
          assert.equal(reply.status, i === 20 ? 429 : 400)
        }
      },
      'accounts',
    )
  }))

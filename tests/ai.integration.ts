import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { connectDatabase, loadHistory, type Database } from '../packages/database/src/index.js'
import {
  aiJob,
  resourceId,
  issuedLink,
  type AIKind,
  type AIJob,
  type AIRequest,
} from '../packages/shared/src/index.js'
import { boardObject, versionSummary } from '../packages/crdt/src/index.js'
import { processJob, startJobs } from '../apps/worker/src/jobs.js'
import { type Generate, ProviderFailure, groq } from '../apps/worker/src/groq.js'
import { setTimeout as delay } from 'node:timers/promises'
import { withStorage } from './storage-fixture.js'
import { withServers } from './board-servers.js'
import { button, createProject, live, register } from './workspace-browser.js'

async function scenario(
  origin: string,
  db: Database,
  url: string,
  restart: () => Promise<void>,
  stopSync: () => Promise<void>,
) {
  const browser = await chromium.launch({ channel: process.env.CI ? 'chromium' : 'chrome' })
  let waitForModel: Promise<void> | undefined
  let release: (() => void) | undefined
  let invalidDiagrams = 0
  let temporary = false
  const online = process.env.LIVE_GROQ === '1'
  const model: Generate = online
    ? groq(process.env.AI_API_KEY ?? '', process.env.AI_MODEL || undefined)
    : async (kind) => {
        if (kind === 'cluster')
          return {
            groups: [
              { label: 'Speed', items: [0, 1, 2] },
              { label: 'Documentation', items: [3, 4, 5] },
            ],
          }
        if (kind === 'diagram')
          return {
            nodes: [
              { shape: 'rect', label: 'Gateway' },
              { shape: 'ellipse', label: 'Storage' },
            ],
            edges: [{ from: 0, to: 1, label: 'Lookup' }],
          }
        return {
          summary: 'We chose PostgreSQL. Add integration tests.',
          actions: [{ source: 0, quote: 'Add integration tests' }],
        }
      }
  let calls = 0
  const worker = () =>
    startJobs(db, url, async (kind, input) => {
      calls++
      await waitForModel
      if (temporary) {
        temporary = false
        throw new ProviderFailure('PROVIDER_TIMEOUT', true)
      }
      if (kind === 'diagram' && invalidDiagrams > 0) {
        invalidDiagrams--
        return {
          nodes: [
            { shape: 'rect', label: 'Client' },
            { shape: 'rect', label: 'Server' },
          ],
          edges: [{ from: 7, to: 0, label: 'Out of bounds' }],
        }
      }
      // The live check only uses the synthetic whiteboard created below.
      if (kind === 'summary' && !online) {
        const values = Array.isArray(input) ? input : []
        const source = values.findIndex(
          (line: unknown) =>
            !!line &&
            typeof line === 'object' &&
            'text' in line &&
            typeof line.text === 'string' &&
            line.text.includes('Add integration tests'),
        )
        return {
          summary: 'The team chose PostgreSQL.',
          actions: [{ source, quote: 'Add integration tests' }],
        }
      }
      return model(kind, input)
    })
  let stop = worker()
  try {
    const owner = await register(browser, origin, 'owner')
    await createProject(owner.page)
    const boardId = resourceId.parse(new URL(owner.page.url()).hash.slice(7))
    const board = '/boards/' + boardId
    const jobs = board + '/ai/jobs'
    async function request(
      client: typeof owner,
      path: string,
      status = 200,
      input?: unknown,
      method = input ? 'POST' : 'GET',
    ) {
      const response = await fetch(origin + '/api' + path, {
        method,
        headers: {
          authorization: 'Bearer ' + client.session.token,
          ...(input ? { 'content-type': 'application/json' } : {}),
        },
        ...(input ? { body: JSON.stringify(input) } : {}),
      })
      assert.equal(response.status, status, method + ' ' + path)
      if (status === 204) return
      const result: unknown = await response.json()
      return result
    }
    async function invite(role: string) {
      const link = issuedLink.parse(await request(owner, board + '/links', 201, { role }))
      const client = await register(browser, origin + '/#invite=' + link.token, role)
      await button(client.page, 'Accept invitation').click()
      await live(client.page, role)
      return client
    }
    const commenter = await invite('commenter')
    const editor = await invite('editor')
    const viewer = await invite('viewer')
    const objects = async () => {
      const data = await request(owner, board + '/objects')
      assert.ok(data && typeof data === 'object' && 'objects' in data)
      return boardObject.array().parse(data.objects)
    }

    const submit = async (input: AIRequest, client = owner) =>
      aiJob.parse(await request(client, jobs, 202, input))
    const read = async (id: string) => aiJob.parse(await request(owner, '/ai/jobs/' + id))
    async function wait(id: string, expected: AIJob['status']) {
      const until = Date.now() + 80000
      for (;;) {
        const item = await read(id)
        if (item.status === expected) return item
        if (
          Date.now() > until ||
          ['failed', 'completed', 'cancelled', 'stale'].includes(item.status)
        )
          assert.fail('Expected ' + expected + ', saw ' + item.status + ' ' + item.error)
        await delay(160)
      }
    }
    async function reverse(id: string, client = editor, expected = 200) {
      return request(client, board + '/ai/actions/' + id + '/undo', expected, undefined, 'POST')
    }
    const action = (kind: AIKind): AIRequest => {
      const id = randomUUID()
      if (kind === 'cluster') return { kind, id, ids: chosen }
      if (kind === 'diagram')
        return {
          kind,
          id,
          prompt:
            'Draw the architecture of a URL shortener, including a client, a service, a cache and a database.',
        }
      return { kind, id }
    }
    const [first] = await objects()
    assert.ok(first)
    const chosen = [first.id]
    await request(
      owner,
      board + '/objects/' + first.id,
      200,
      { text: 'Faster CI builds', x: -420, y: -185, w: 180, h: 145 },
      'PATCH',
    )
    for (const [i, text] of [
      'Speed up builds',
      'Shorten test runs',
      'Better docs',
      'Write deployment guide',
      'Document local setup',
      'Decision: use PostgreSQL',
      'Next step: Add integration tests',
    ].entries()) {
      const response = await request(owner, board + '/objects', 200, {
        type: 'sticky',
        x: -420 + 240 * ((i + 1) % 4),
        y: -185 + 250 * Math.floor((i + 1) / 4),
        w: 180,
        h: 145,
        text,
      })
      assert.ok(response && typeof response === 'object' && 'id' in response)
      if (i < 5) chosen.push(resourceId.parse(response.id))
    }
    const baseline = await objects()
    assert.equal(baseline.length, 8)
    const a = owner.page,
      b = editor.page,
      v = viewer.page
    const jobButton = 'AI facilitator'
    for (const key of chosen)
      await a.locator('[data-note="' + key + '"] textarea').click({ modifiers: ['Shift'] })
    await button(a, jobButton).click()
    await button(v, jobButton).click()
    assert.equal(await button(v, 'Draw diagram').count(), 0)
    await request(viewer, jobs, 403, action('summary'))
    await request(commenter, jobs, 403, action('summary'))
    await request(owner, jobs, 400, { kind: 'run', id: randomUUID() })
    await request(owner, jobs, 400, {
      kind: 'cluster',
      id: randomUUID(),
      ids: [first.id, first.id],
    })
    async function visible(client: typeof owner, job: AIJob) {
      await client.page
        .locator('[data-ai-job="' + job.id + '"][data-stage="completed"]')
        .waitFor({ timeout: 20000 })
    }
    const before = async () => (await loadHistory(db, boardId)).board.head
    for (const kind of ['cluster', 'diagram', 'summary'] as const) {
      const requestData = action(kind)
      const head = await before()
      let id = requestData.id
      if (kind === 'cluster') {
        const pick = button(a, 'Group stickies (6)')
        await pick.waitFor()
        const sending = a.waitForResponse(
          (response) =>
            response.url() === origin + '/api' + jobs && response.request().method() === 'POST',
        )
        await pick.click()
        const queued = aiJob.parse(await (await sending).json())
        id = queued.id
        assert.equal(queued.status, 'queued')
      } else if (kind === 'diagram' && requestData.kind === 'diagram') {
        await a.getByLabel('Architecture prompt').fill(requestData.prompt)
        const response = a.waitForResponse(
          (response) =>
            response.url() === origin + '/api' + jobs && response.request().method() === 'POST',
        )
        await button(a, 'Draw diagram').click()
        id = aiJob.parse(await (await response).json()).id
      } else {
        const response = a.waitForResponse(
          (response) =>
            response.url() === origin + '/api' + jobs && response.request().method() === 'POST',
        )
        await button(a, 'Summarize board').click()
        id = aiJob.parse(await (await response).json()).id
      }
      const done = await wait(id, 'completed')
      assert.equal(await before(), head + 1)
      await Promise.all([visible(owner, done), visible(viewer, done)])
      const notes = await objects()
      const affected = notes.filter((note) => done.affected.includes(note.id))
      assert.equal(affected.length, done.affected.length)
      for (const client of [a, b, v]) {
        // Generated frames can be outside the current viewport.
        await client.locator('.workspace[data-object-count="' + notes.length + '"]').waitFor()
        await button(client, 'Fit content').click()
        await client.waitForFunction(
          (total) => document.querySelectorAll('[data-note]').length === total,
          notes.length,
        )
      }
      if (kind === 'cluster') {
        assert.deepEqual(
          notes.filter((n) => !done.affected.includes(n.id)),
          baseline.filter((n) => !chosen.includes(n.id)),
        )
        assert.equal(affected.filter((n) => n.type === 'sticky').length, 6)
        assert.ok(affected.some((n) => n.type === 'frame' && n.text.trim()))
      } else if (kind === 'diagram') {
        assert.ok(affected.some((n) => n.type === 'connector' && n.from && n.to))
        assert.ok(affected.some((n) => n.type === 'rect' || n.type === 'ellipse'))
      } else {
        assert.ok(affected.some((n) => n.type === 'text' && /postgres/i.test(n.text)))
        assert.ok(affected.some((n) => n.type === 'sticky' && /test/i.test(n.text)))
      }
      await reverse(id, viewer, 403)
      await reverse(id, commenter, 403)
      await b.reload()
      await live(b, 'editor')
      await button(b, jobButton).click()
      const row = b.locator('[data-ai-job="' + id + '"]')
      await row.getByRole('button', { name: 'Undo AI action' }).click()
      await row.getByText(/Undone/).waitFor()
      await v
        .locator('[data-ai-job="' + id + '"]')
        .getByText(/Undone/)
        .waitFor()
      await reverse(id)
      assert.equal(await before(), head + 2)
      assert.deepEqual(await objects(), baseline)
      const generated = affected.find((n) => !chosen.includes(n.id))
      assert.ok(generated)
      for (const page of [a, b, v])
        await page.locator('[data-note="' + generated.id + '"]').waitFor({ state: 'detached' })
      console.log(kind, 'completed and undone by a reconnected editor', affected.length, 'objects')
    }
    if (online) return

    const diagram = action('diagram')
    const start = await before()
    // A request committed while the consumer is offline has no live notification.
    await stop()
    const [one, two] = await Promise.all([submit(diagram), submit(diagram)])
    assert.equal(one.id, two.id)
    assert.equal(one.status, 'queued')
    await stopSync()
    stop = worker()
    // Output committed while sync is stopped must be applied by the next writer.
    await wait(one.id, 'applying')
    await restart()
    const done = await wait(one.id, 'completed')
    await a.reload()
    await live(a, 'owner')
    const count = calls
    await processJob(db, one.id, model)
    assert.equal(calls, count)
    const repeated = await submit(diagram)
    assert.equal(repeated.status, 'completed')
    assert.equal(await before(), start + 1)
    const changed = (await objects()).find((n) => done.affected.includes(n.id) && n.type === 'rect')
    assert.ok(changed)
    await request(
      owner,
      board + '/objects/' + changed.id,
      200,
      { text: 'Later client edit' },
      'PATCH',
    )
    const previous = await objects()
    const wire = previous.find((n) => n.from === changed.id || n.to === changed.id)
    assert.ok(wire)
    await request(editor, board + '/objects/' + changed.id, 200, { x: changed.x - 80 }, 'PATCH')
    await v.locator('[data-note="' + changed.id + '"][data-x="' + (changed.x - 80) + '"]').waitFor()
    const updated = (await objects()).find((n) => n.id === wire.id)
    assert.ok(updated)
    assert.notEqual(updated.x, wire.x)
    assert.equal(updated.from, wire.from)
    assert.equal(updated.to, wire.to)
    await reverse(one.id, editor, 409)
    assert.ok((await objects()).some((n) => n.text === 'Later client edit'))
    const priorHead = await before()
    invalidDiagrams = 1
    const recovered = await submit(action('diagram'))
    assert.equal((await wait(recovered.id, 'completed')).attempts, 2)
    assert.equal(await before(), priorHead + 1)

    invalidDiagrams = 2
    const broken = await submit(action('diagram'))
    const failed = await wait(broken.id, 'failed')
    assert.equal(failed.error, 'INVALID_OUTPUT')
    assert.equal(failed.attempts, 2)
    assert.equal(await before(), priorHead + 1)
    temporary = true
    await request(owner, jobs + '/' + broken.id + '/retry', 200, undefined, 'POST')
    assert.equal((await wait(broken.id, 'completed')).attempts, 2)
    function hold() {
      waitForModel = new Promise<void>((resolve) => {
        release = resolve
      })
    }
    hold()
    const stale = await submit(action('summary'))
    await wait(stale.id, 'generating')
    await request(
      owner,
      board + '/objects/' + first.id,
      200,
      { text: 'The decision changed' },
      'PATCH',
    )
    release?.()
    await wait(stale.id, 'stale')
    hold()
    const revoked = await submit(action('diagram'), editor)
    await wait(revoked.id, 'generating')
    await request(
      owner,
      board + '/members/' + editor.session.user.id,
      204,
      { role: 'viewer' },
      'PATCH',
    )
    const last = await before()
    release?.()
    await wait(revoked.id, 'failed')
    assert.equal(await before(), last)
    hold()
    const cancel = await submit(action('diagram'))
    await wait(cancel.id, 'generating')
    await request(owner, jobs + '/' + cancel.id + '/cancel', 200, undefined, 'POST')
    release?.()
    await wait(cancel.id, 'cancelled')
    assert.equal(await before(), last)
    hold()
    const previousVersion = await submit(action('diagram'))
    await wait(previousVersion.id, 'generating')
    const saved = versionSummary.parse(
      await request(owner, board + '/versions', 201, { label: 'Before restore test' }),
    )
    const snapshot = await objects()
    await request(owner, board + '/versions/' + saved.id + '/restore', 200, undefined, 'POST')
    release?.()
    await wait(previousVersion.id, 'stale')
    assert.deepEqual(await objects(), snapshot)
    await reverse(broken.id, owner, 409)
    const restored = await read(broken.id)
    assert.equal(restored.current, false)
    assert.ok(calls >= 9)
  } finally {
    release?.()
    await browser.close()
    await stop()
  }
}

test('shared AI jobs, safe reversal, stale input and durable retry', { timeout: 180000 }, () =>
  withStorage(async ({ url }) => {
    const address = url()
    const storage = connectDatabase(address)
    try {
      await withServers(
        address,
        (origin, restart, stopSync) => scenario(origin, storage.db, address, restart, stopSync),
        'accounts',
      )
    } finally {
      await storage.close()
    }
  }),
)

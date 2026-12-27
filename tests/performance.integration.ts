import assert from 'node:assert/strict'
import { cpus } from 'node:os'
import { test } from 'node:test'
import { chromium, type Page } from 'playwright'
import { Board, type Note } from '../packages/crdt/src/index.js'
import {
  compactBoard,
  connectDatabase,
  loadHistory,
  type Database,
} from '../packages/database/src/index.js'
import { withServers } from './board-servers.js'
import { withStorage } from './storage-fixture.js'
import { register, live } from './workspace-browser.js'

const viewport = { width: 1440, height: 900 }
const count = 2000
const kinds = ['sticky', 'rect', 'ellipse', 'text', 'connector', 'frame'] as const
function id(i: number) {
  return '00000000-0000-4000-8000-' + String(i + 1).padStart(12, '0')
}
async function seed(db: Database, boardId: string) {
  const notes: Note[] = []
  for (let i = 0; i < count; i++) {
    const type = kinds[i % kinds.length]
    assert.ok(type)
    const x = ((i % 50) - 25) * 240
    const y = (Math.floor(i / 50) - 20) * 180
    const note: Note = { id: id(i), x, y, w: 180, h: 124, text: type + ' ' + i, type }
    if (type === 'connector') {
      note.from = id(i - 3)
      note.to = id(i - 2)
    }
    notes.push(note)
  }
  const doc = new Board()
  doc.batch(notes, [])
  assert.equal(doc.notes().length, count)
  const { board } = await loadHistory(db, boardId)
  assert.equal(board.head, 0)
  const bytes = Buffer.from(doc.snapshot())
  await compactBoard(db, boardId, board, bytes)
  assert.equal((await loadHistory(db, boardId)).snapshot?.payload.length, bytes.length)
  console.log(
    'fixture',
    bytes.length,
    'bytes',
    Object.fromEntries(kinds.map((k) => [k, notes.filter((n) => n.type === k).length])),
  )
}

// Mark the state event on either side of the real synchronous message handler.
// Use the next painted live viewport, including application and account startup.
async function instrument(page: Page) {
  await page.addInitScript(() => {
    const Native = window.WebSocket
    window.WebSocket = class extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols)
        this.addEventListener('open', () => performance.mark('opened'))
        this.addEventListener('message', (event) => {
          if (typeof event.data === 'string' && event.data.startsWith('{"kind":"state"')) {
            performance.mark('received', { detail: event.data.length })
          }
        })
        queueMicrotask(() =>
          this.addEventListener('message', (event) => {
            if (typeof event.data === 'string' && event.data.startsWith('{"kind":"state"'))
              performance.mark('applied')
          }),
        )
      }
    }
    const observer = new MutationObserver(() => {
      if (
        !document.querySelector('[data-status="Live"]') ||
        !document.querySelector('.workspace[data-object-count="2000"] textarea')
      )
        return
      observer.disconnect()
      requestAnimationFrame(() => requestAnimationFrame(() => performance.mark('interactive')))
    })
    observer.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-status', 'data-object-count'],
    })
  })
}
async function open(page: Page, url: string) {
  if (page.url() === url) await page.reload({ waitUntil: 'commit' })
  else await page.goto(url, { waitUntil: 'commit' })
  await page.waitForFunction(() => performance.getEntriesByName('interactive').length > 0)
  return page.evaluate(() => {
    const marks = new Map(
      performance.getEntriesByType('mark').map((entry) => [entry.name, entry.startTime]),
    )
    const opened = marks.get('opened')
    const received = marks.get('received')
    const applied = marks.get('applied')
    const interactive = marks.get('interactive')
    if (!opened || !received || !applied || !interactive)
      throw new Error('Missing live board timing')
    const message = performance.getEntriesByName('received')[0]
    if (performance.getEntriesByName('interactive').length !== 1)
      throw new Error('Expected a fresh navigation')
    return {
      total: Math.round(interactive),
      socketOpen: Math.round(opened),
      stateWait: Math.round(received - opened),
      stateChars: message instanceof PerformanceMark ? Number(message.detail) : 0,
      apply: Math.round(applied - received),
      render: Math.round(interactive - applied),
      mounted: document.querySelectorAll('[data-note]').length,
    }
  })
}

function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const percentile = (fraction: number) =>
    Number(sorted[Math.ceil(sorted.length * fraction) - 1]?.toFixed(1))
  return { p50: percentile(0.5), p95: percentile(0.95), max: percentile(1) }
}
async function pan(page: Page) {
  await page.getByRole('button', { name: 'Hand', exact: true }).click()
  await page.mouse.move(1230, 490)
  await page.mouse.down()
  await page.evaluate(() => {
    const scene = document.querySelector('.scene')
    if (!scene) throw new Error('Missing scene')
    let last = ''
    let moving = true
    window.addEventListener(
      'pointerup',
      () => {
        moving = false
      },
      { once: true },
    )
    void (async () => {
      while (moving) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
        if (scene instanceof HTMLElement && scene.style.transform !== last) {
          last = scene.style.transform
          performance.mark('pan-frame')
        }
      }
    })()
  })
  const distant = page.locator('[data-note="' + id(1032) + '"]')
  assert.equal(await distant.count(), 0)
  for (let pass = 0; pass < 2; pass++) {
    await page.mouse.move(210, 490, { steps: 60 })
    await distant.waitFor({ state: 'attached' })
    await page.mouse.move(1230, 490, { steps: 60 })
    await distant.waitFor({ state: 'detached' })
  }
  await page.mouse.up()
  const frames = await page.evaluate(async () => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    )
    return performance.getEntriesByName('pan-frame').map((mark) => mark.startTime)
  })
  const times = frames.slice(1).map((t, i) => t - (frames[i] ?? t))
  assert.ok(times.length > 0)
  console.log(
    'pan',
    JSON.stringify({
      ...stats(times),
      changes: times.length,
      over50: times.filter((t) => t > 50).length,
      ms: Math.round(times.reduce((a, b) => a + b)),
    }),
  )
  await page.getByRole('button', { name: 'Hand', exact: true }).click()
}

async function measure(origin: string, db: Database) {
  const browser = await chromium.launch({ channel: process.env.CI ? 'chromium' : 'chrome' })
  try {
    const { page: owner, session } = await register(browser, origin, 'Benchmark')
    const board = session.board
    assert.ok(board)
    const storageState = await owner.context().storageState()
    await owner.close()
    await seed(db, board)
    const url = origin + '/#board=' + board
    console.log('environment', browser.version(), process.version, cpus()[0]?.model, viewport)
    const cold: number[] = [],
      warm: number[] = []
    for (let trial = 1; trial <= 5; trial++) {
      const page = await browser.newPage({ storageState, viewport })
      await instrument(page)
      const first = await open(page, url)
      cold.push(first.total)
      await page.locator('[data-cached="true"]').waitFor()
      const repeat = await open(page, url)
      warm.push(repeat.total)
      console.log(JSON.stringify({ trial, cold: first, warm: repeat }))
      if (trial === 5) {
        assert.ok(repeat.mounted > 0 && repeat.mounted < count)
        await pan(page)
        const peer = await browser.newPage({ storageState, viewport })
        await peer.goto(url)
        await live(peer, 'owner')
        const note = '[data-note="' + id(1026) + '"]'
        await page.locator(note + ' .grip').click()
        await page.locator(note + '[data-selected="true"]').waitFor()
        await page.keyboard.press('ArrowRight')
        await peer.locator(note + '[data-x="245"]').waitFor()
        await peer.locator(note + ' textarea').fill('Shared at scale')
        await page.waitForFunction(
          (selector) =>
            document.querySelector<HTMLTextAreaElement>(selector)?.value === 'Shared at scale',
          note + ' textarea',
        )
        await live(peer, 'owner')
        await live(page, 'owner')
        await page.getByRole('button', { name: 'Fit content', exact: true }).click()
        await page.waitForFunction(
          (expected) => document.querySelectorAll('[data-note]').length === expected,
          count,
        )
        assert.equal(await page.locator(note + '[data-selected="true"]').count(), 1)
        console.log('selection, movement, peer text and fit confirmed')
      }
      await page.context().close()
    }
    const misses = [...cold, ...warm].filter((ms) => ms >= 2000).length
    console.log('load ms', JSON.stringify({ cold: stats(cold), warm: stats(warm), misses }))
    assert.equal(misses, 0, 'Board opening reached the two-second limit')
  } finally {
    await browser.close()
  }
}
test('2,000 objects: opening, camera motion and concurrent editing', { timeout: 240000 }, () =>
  withStorage(async ({ url }) => {
    const address = url()
    const storage = connectDatabase(address)
    try {
      await withServers(address, (origin) => measure(origin, storage.db), 'performance')
    } finally {
      await storage.close()
    }
  }),
)

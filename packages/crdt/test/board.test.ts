import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { Board, noteInput, notePatch, textLimit, type Note } from '../src/index.js'

const initial: Note = {
  id: randomUUID(),
  type: 'sticky',
  x: 10,
  y: 30,
  w: 200,
  h: 150,
  text: 'A🍋B',
}

function pair() {
  const left = new Board()
  const right = new Board()
  right.apply(left.create(initial))
  return { left, right }
}

describe('Yjs sticky notes', () => {
  it('merges concurrent geometry and collaborative text by stable ID', () => {
    const { left, right } = pair()
    const move = left.patch(initial.id, { x: 60, y: 55 })
    const text = right.patch(initial.id, { text: 'A🍎B' })
    right.apply(move)
    left.apply(text)
    expect(left.notes()).toEqual([{ ...initial, x: 60, y: 55, text: 'A🍎B' }])
    expect(right.notes()).toEqual(left.notes())
  })
  it('keeps two simultaneous insertions and handles a duplicate delivery', () => {
    const { left, right } = pair()
    const a = left.patch(initial.id, { text: 'Aa🍋B' })
    const b = right.patch(initial.id, { text: 'Ab🍋B' })
    left.apply(b)
    left.apply(b)
    right.apply(a)
    expect(left.notes()).toEqual(right.notes())
    expect(left.notes()[0]?.text).toMatch(/^A(ab|ba)🍋B$/u)
  })
  it('converges when the same scalar is assigned in different orders', () => {
    const { left, right } = pair()
    const a = left.patch(initial.id, { x: 20 })
    const b = right.patch(initial.id, { x: 80 })
    left.apply(b)
    right.apply(a)
    expect(left.notes()).toEqual(right.notes())
    expect([20, 80]).toContain(left.notes()[0]?.x)
  })
  it('rejects updates with missing dependencies without mutating the original', () => {
    const { left, right } = pair()
    const first = right.patch(initial.id, { text: 'A🍋B1' })
    const second = right.patch(initial.id, { text: 'A🍋B12' })
    expect(() => left.stage(second)).toThrow()
    expect(left.notes()).toEqual([initial])
    expect(left.stage(first).stage(second).notes()).toEqual(right.notes())
  })
  it('rejects foreign roots, deletes and invalid geometry during staging', () => {
    const { left } = pair()
    for (const mutate of [
      (doc: Y.Doc) => doc.getMap('roles').set('viewer', 'owner'),
      (doc: Y.Doc) => doc.getMap('objects').delete(initial.id),
      (doc: Y.Doc) => {
        const map = doc.getMap<unknown>('objects').get(initial.id)
        if (map instanceof Y.Map) {
          const text: unknown = map.get('text')
          if (text instanceof Y.Text) text.format(0, 1, { bold: true })
        }
      },
      (doc: Y.Doc) => {
        const map = doc.getMap<unknown>('objects').get(initial.id)
        if (map instanceof Y.Map) map.set('w', -1)
      },
    ]) {
      const bad = new Y.Doc()
      Y.applyUpdate(bad, left.snapshot())
      mutate(bad)
      expect(() => left.stage(Y.encodeStateAsUpdate(bad))).toThrow()
      expect(left.notes()).toEqual([initial])
    }
  })
})

describe('collaboration input boundaries', () => {
  it('preserves both inserts past the editing limit in either order and allows gradual shortening', () => {
    const server = new Board()
    const base = 'a'.repeat(textLimit - 1)
    const left = new Board()
    const right = new Board()
    left.apply(server.create({ ...initial, text: base }))
    right.apply(server.snapshot())
    const first = left.patch(initial.id, { text: 'A' + base })
    const second = right.patch(initial.id, { text: base + 'B' })
    const merged = server.stage(first).stage(second)
    const expected = [{ ...initial, text: 'A' + base + 'B' }]
    expect(merged.notes()).toEqual(expected)
    expect(server.stage(second).stage(first).notes()).toEqual(expected)
    const third = new Board()
    third.apply(server.snapshot())
    const extra = third.patch(initial.id, { text: 'C' + base })
    const large = merged.stage(extra)
    const text = large.notes()[0]?.text
    if (!text) throw new Error('Missing note')
    expect(() => large.patch(initial.id, { text: text + '!' })).toThrow()
    large.patch(initial.id, { text: text.slice(1) })
    large.patch(initial.id, { text: 'shorter' })
    expect(large.notes()[0]?.text).toBe('shorter')
    expect(notePatch.safeParse({ text }).success).toBe(false)
    expect(() => new Board().create({ ...initial, text })).toThrow()
  })

  it('rejects a single oversized socket insertion', () => {
    const { left } = pair()
    const doc = new Y.Doc()
    Y.applyUpdate(doc, left.snapshot())
    const vector = Y.encodeStateVector(doc)
    const map = doc.getMap<Y.Map<Y.Text>>('objects').get(initial.id)
    map?.get('text')?.insert(0, 'a'.repeat(textLimit + 1))
    expect(() => left.stage(Y.encodeStateAsUpdate(doc, vector))).toThrow('Text update too large')
    expect(left.notes()).toEqual([initial])
  })

  it.each(['A\ud800B', '\udc00', '\udc00\ud800'])(
    'rejects unpaired surrogates before mutation',
    (text) => {
      const { left } = pair()
      expect(() => new Board().create({ ...initial, text })).toThrow()
      expect(() => left.patch(initial.id, { text, x: 9 })).toThrow()
      expect(left.notes()).toEqual([initial])
    },
  )

  it('round-trips emoji, multiple scripts and decomposed characters exactly', () => {
    const { left, right } = pair()
    const text = 'नमस्ते 🧑🏽‍💻 你好 cafe\u0301'
    right.apply(left.patch(initial.id, { text }))
    expect(right.notes()).toEqual([{ ...initial, text }])
  })

  it('tracks a cursor and selected text around remote changes', () => {
    const { left, right } = pair()
    const cursor = left.anchorSelection(initial.id, 1, 1)
    const selected = left.anchorSelection(initial.id, 1, 3)
    left.apply(right.patch(initial.id, { text: 'new A🍋B' }))
    left.apply(right.patch(initial.id, { text: 'new A🍋B!' }))
    expect(cursor()).toEqual({ start: 5, end: 5 })
    expect(selected()).toEqual({ start: 5, end: 7 })
  })
})

describe('drawing gestures', () => {
  it('validates the entire group before writing and preserves a remote text insertion', () => {
    const a = new Board(),
      b = new Board()
    const first = initial,
      second = { ...initial, id: randomUUID(), type: 'rect' as const }
    b.apply(a.create(first))
    b.apply(a.create(second))
    a.trackEdits()
    expect(() =>
      a.patchMany(
        new Map([
          [first.id, { x: 40 }],
          [second.id, { w: -1 }],
        ]),
      ),
    ).toThrow()
    expect(a.notes().find((n) => n.id === first.id)?.x).toBe(first.x)
    const next = b.stage(
      a.patchMany(
        new Map([
          [first.id, { x: 40 }],
          [second.id, { x: 70 }],
        ]),
      ),
    )
    a.apply(next.patch(second.id, { text: 'Remote' }))
    const undo = a.reverse(false)
    assertUpdate(undo)
    const reverted = next.stage(undo)
    expect(reverted.notes()).toEqual(a.notes())
    expect(reverted.notes().every((n) => n.x === first.x)).toBe(true)
    expect(reverted.notes().find((n) => n.id === second.id)?.text).toBe('Remote')
    const redo = a.reverse(true)
    assertUpdate(redo)
    expect(reverted.stage(redo).notes()).toEqual(next.notes())
  })

  it('preserves concurrent text when undoing and redoing local typing', () => {
    const a = new Board(),
      b = new Board()
    b.apply(a.create(initial))
    a.trackEdits()
    b.apply(a.patch(initial.id, { text: 'Local ' + initial.text }))
    a.apply(b.patch(initial.id, { text: 'Local ' + initial.text + ' remote' }))
    const undo = a.reverse(false)
    assertUpdate(undo)
    expect(b.stage(undo).notes()[0]?.text).toBe(initial.text + ' remote')
    expect(a.reverse(false)).toBeUndefined()
  })

  it('rejects dangling and spoofed links and preserves text while an object is hidden', () => {
    const a = new Board(),
      b = new Board()
    b.apply(a.create(initial))
    const end = { ...initial, id: randomUUID(), x: 500, type: 'ellipse' as const }
    const line = {
      ...initial,
      type: 'connector' as const,
      id: randomUUID(),
      from: initial.id,
      to: end.id,
    }
    expect(() => a.create(line)).toThrow()
    expect(() => a.create({ ...line, type: 'text' })).toThrow()
    b.apply(a.create(end))
    b.apply(a.create(line))
    const hidden = b.stage(a.visibility(initial.id, false))
    expect(hidden.notes()).toEqual([end])
    a.apply(hidden.patch(initial.id, { text: 'Still here' }))
    const result = hidden.stage(a.visibility(initial.id, true))
    expect(result.notes()).toEqual(a.notes())
    expect(result.notes().find((n) => n.id === initial.id)?.text).toBe('Still here')
    expect(() => a.stage(b.patch(initial.id, { w: 55 }))).toThrow()
  })
})
function assertUpdate(value: Uint8Array | undefined): asserts value is Uint8Array {
  expect(value).toBeInstanceOf(Uint8Array)
  if (!value) throw new Error('Missing update')
}

it.each(['sticky', 'text', 'rect', 'ellipse', 'connector', 'frame'])(
  'accepts the common creation fields for %s',
  (type) => {
    const input = noteInput.parse({ type, x: 150, y: -50, w: 190, h: 170, text: 'Label' })
    const item = { ...input, id: randomUUID() }
    const a = new Board()
    const b = new Board()
    b.apply(a.create(item))
    expect(b.notes()).toEqual([item])
  },
)

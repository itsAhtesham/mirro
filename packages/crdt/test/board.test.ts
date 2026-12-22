import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { Board, notePatch, textLimit, type Note } from '../src/index.js'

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

import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { Board, type Note } from '../src/index.js'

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

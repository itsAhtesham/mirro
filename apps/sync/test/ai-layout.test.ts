import { it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { validateOutput } from '@mirro/shared'
import { Board, type Note } from '@mirro/crdt'
import { inverse, stageAction, captureInput, layout } from '../src/ai-layout.js'
const a = { id: randomUUID(), text: 'Approve the change.' }
const b = { id: randomUUID(), text: 'Add tests.' }

it('keeps later text and unrelated edits during a single shared Yjs reversal', () => {
  const doc = new Board()
  const note = (source: typeof a, x: number): Note => ({
    ...source,
    x,
    y: 80,
    type: 'sticky',
    w: 145,
    h: 140,
  })
  doc.create(note(a, 15))
  doc.create(note(b, 200))
  const other = note({ id: randomUUID(), text: 'Separate' }, 300)
  doc.create(other)
  const request = { kind: 'cluster', id: randomUUID(), ids: [a.id, b.id] } as const
  const input = captureInput(doc.notes(), { ...request, ids: [...request.ids] })
  const output = validateOutput(
    'cluster',
    { groups: [{ label: 'Patches', items: [0, 1] }] },
    input.sources,
  )
  const group = layout(doc.notes(), input, output)
  const committed = stageAction(doc, group)
  const peer = new Board()
  peer.apply(doc.snapshot())
  peer.apply(committed.payload)
  expect(peer.notes()).toEqual(committed.staged.notes())
  const before = doc.notes().filter((row) => row.id !== other.id)
  peer.patch(a.id, { text: 'Text after clustering' })
  peer.patch(other.id, { x: 825 })
  const undone = stageAction(peer, inverse(peer.notes(), before, committed.after))
  peer.apply(undone.payload)
  expect(peer.notes()).toHaveLength(3)
  expect(peer.notes().find((n) => n.id === a.id)).toMatchObject({
    text: 'Text after clustering',
    x: 15,
    y: 80,
  })
  expect(peer.notes().find((n) => n.id === other.id)).toMatchObject({ x: 825 })
  const frame = group.create[0]
  if (!frame) throw new Error('Missing frame')
  const competing = committed.staged
  competing.patch(a.id, { x: 820 })
  expect(() => inverse(competing.notes(), before, committed.after)).toThrow()
})

import { isDeepStrictEqual } from 'node:util'
import { createHash, randomUUID } from 'node:crypto'
import { Board, boardObject, type Note } from '@mirro/crdt'
import type { AIRequest, JobData, Result } from '@mirro/shared'
import { StorageError } from '@mirro/database'
import { Rejected } from './failure.js'

export function captureInput(notes: Note[], request: AIRequest): JobData {
  const relevant: Note[] = []
  if (request.kind === 'cluster') {
    const byId = new Map(notes.map((n) => [n.id, n]))
    if (new Set(request.ids).size !== request.ids.length) throw new Rejected(400, 'SELECT_STICKIES')
    for (const id of request.ids) {
      const item = byId.get(id)
      if (item?.type !== 'sticky' || !item.text.trim()) throw new Rejected(400, 'SELECT_STICKIES')
      relevant.push(item)
    }
  } else if (request.kind === 'summary') {
    relevant.push(...notes.filter((n) => n.text.trim()))
    if (!relevant.length) throw new Rejected(400, 'EMPTY_INPUT')
  }
  // Recheck only the fields that informed this job. A diagram uses the current
  // board bounds at apply time, so it need not invalidate unrelated edits.
  const sources = relevant.map(({ id, text }) => ({ id, text }))
  const fingerprint = createHash('sha256')
    .update(JSON.stringify(request.kind === 'cluster' ? relevant : sources))
    .digest('hex')
  const size = JSON.stringify(sources.map((row) => row.text)).length
  if (
    size > (request.kind === 'cluster' ? 5000 : 40000) ||
    sources.length > 1000 ||
    sources.some((n) => n.text.length > 4096)
  )
    throw new Rejected(400, 'INPUT_TOO_LARGE')
  return { request, sources, fingerprint }
}

type Changes = { create: Note[]; move: Note[]; hide: string[] }
export function layout(notes: Note[], input: JobData, result: Result): Changes {
  const create: Note[] = []
  const move: Note[] = []
  let left = notes.reduce((edge, n) => Math.max(edge, n.x + n.w / 2 + 100), -200)
  const add = (type: Note['type'], text: string, x: number, y: number, w: number, h: number) => {
    const note: Note = { id: randomUUID(), type, text, x, y, w, h }
    create.push(note)
    return note
  }
  if ('groups' in result) {
    const selected = new Map(notes.map((note) => [note.id, note]))
    for (const group of result.groups) {
      const items = group.items.map((i) => {
        const entry = input.sources[i]
        const note = entry && selected.get(entry.id)
        if (!note || note.type !== 'sticky') throw new Error('Missing sticky')
        return note
      })
      const columns = Math.ceil(Math.sqrt(items.length))
      const width = Math.max(...items.map((n) => n.w)) + 24
      const height = Math.max(...items.map((n) => n.h)) + 24
      const w = columns * width + 32
      const h = Math.ceil(items.length / columns) * height + 72
      add('frame', group.label, left + w / 2, 0, w, h)
      items.forEach((note, index) =>
        move.push({
          ...note,
          x: left + 16 + ((index % columns) + 0.5) * width,
          y: -h / 2 + 56 + (Math.floor(index / columns) + 0.5) * height,
        }),
      )
      left += w + 48
    }
  } else if ('nodes' in result) {
    const nodes = result.nodes.map((node, i) =>
      add(node.shape, node.label, left + 110 + (i % 4) * 300, Math.floor(i / 4) * 220, 210, 116),
    )
    for (const link of result.edges) {
      const a = nodes[link.from],
        b = nodes[link.to]
      if (!a || !b) throw new Error('Missing endpoint')
      const line = add('connector', link.label, (a.x + b.x) / 2, (a.y + b.y) / 2, 100, 100)
      line.from = a.id
      line.to = b.id
    }
  } else {
    const rows = Math.ceil(result.actions.length / 3)
    const height = 390 + rows * 208
    add('frame', 'Board summary and next steps', left + 414, height / 2, 828, height)
    add('text', result.summary, left + 414, 184, 760, 242)
    if (rows) add('text', 'Action items', left + 414, 343, 760, 80)
    result.actions.forEach((item, i) =>
      add(
        'sticky',
        item.quote,
        left + 150 + (i % 3) * 263,
        490 + Math.floor(i / 3) * 208,
        238,
        186,
      ),
    )
  }
  return { create, move, hide: [] }
}

export function inverse(notes: Note[], before: unknown, after: unknown): Changes {
  const original = boardObject.array().parse(before)
  const expected = boardObject.array().nonempty().parse(after)
  const moved = new Set(original.map((n) => n.id))
  const added = new Set(expected.filter((n) => !moved.has(n.id)).map((n) => n.id))
  const current = new Map(notes.map((n) => [n.id, n]))
  const conflict = expected.some((result) => {
    const now = current.get(result.id)
    if (!now) return true
    if (moved.has(result.id)) return now.x !== result.x || now.y !== result.y
    return !isDeepStrictEqual(now, result)
  })
  const linked = notes.some(
    (n) => !added.has(n.id) && ((n.from && added.has(n.from)) || (n.to && added.has(n.to))),
  )
  if (conflict || linked) throw new StorageError('AI_CONFLICT')
  return { create: [], move: original, hide: [...added] }
}

export function stageAction(live: Board, edit: Changes) {
  const staged = new Board()
  staged.apply(live.snapshot())
  const payload = Buffer.from(staged.batch(edit.create, edit.move, edit.hide))
  const ids = new Set([...edit.create, ...edit.move].map((note) => note.id))
  const after = staged.notes().filter((n) => ids.has(n.id))
  if (after.length !== ids.size || payload.length > 48000) throw new Error('Invalid result')
  return { staged, payload, after }
}

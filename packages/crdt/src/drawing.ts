import type { Note } from './protocol.js'

type Point = { x: number; y: number }

// Intersect the ray from the centre with the object's outline.
function boundary(shape: Note, toward: Point) {
  const dx = toward.x - shape.x,
    dy = toward.y - shape.y
  const u = (Math.abs(dx) * 2) / shape.w,
    v = (Math.abs(dy) * 2) / shape.h
  const distance = shape.type === 'ellipse' ? Math.hypot(u, v) : Math.max(u, v)
  if (distance <= 1) return { x: shape.x, y: shape.y }
  return { x: shape.x + dx / distance, y: shape.y + dy / distance }
}

export function endpoints(line: Note, objects: ReadonlyMap<string, Note>) {
  const from = line.from && objects.get(line.from)
  const to = line.to && objects.get(line.to)
  if (from && to) return { start: boundary(from, to), end: boundary(to, from) }
  return {
    start: { x: line.x - line.w / 2, y: line.y - line.h / 2 },
    end: { x: line.x + line.w / 2, y: line.y + line.h / 2 },
  }
}

// Project links on read so two clients moving opposite ends never race to write a line.
export function resolveLinks(notes: Note[]) {
  const objects = new Map(notes.map((note) => [note.id, note]))
  const visible: Note[] = []
  for (const note of notes) {
    if (!note.from || !note.to) {
      visible.push(note)
      continue
    }
    if (!objects.has(note.from) || !objects.has(note.to)) continue
    const { start, end } = endpoints(note, objects)
    visible.push({
      ...note,
      x: (start.x + end.x) / 2,
      y: (start.y + end.y) / 2,
      w: Math.abs(end.x - start.x),
      h: Math.abs(end.y - start.y),
    })
  }
  return visible
}

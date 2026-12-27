import { maxDimension, coordinateLimit, type Note } from '@mirro/crdt'
import { minCanvasDimension, type Point, type Box } from './geometry.js'
import type { Drawing } from './requests.js'

export const tools = [
  { type: 'text', label: 'Text', key: 'T', w: 240, h: 90 },
  { type: 'rect', label: 'Rectangle', key: 'R', w: 200, h: 130 },
  { type: 'ellipse', label: 'Ellipse', key: 'E', w: 200, h: 140 },
  { type: 'connector', label: 'Connector', key: 'C', w: 180, h: 100 },
  { type: 'frame', label: 'Frame', key: 'F', w: 480, h: 340 },
] as const
export type Tool = (typeof tools)[number]

function size(distance: number, fallback: number) {
  return Math.abs(distance) < 4
    ? fallback
    : Math.max(minCanvasDimension, Math.min(maxDimension, Math.round(Math.abs(distance))))
}

export function drawing(tool: Tool, start: Point, end: Point): Drawing {
  const dx = end.x - start.x,
    dy = end.y - start.y
  const w = size(dx, tool.w),
    h = size(dy, tool.h)
  const center = (value: number) =>
    Math.max(-coordinateLimit, Math.min(coordinateLimit, Math.round(value)))
  return {
    type: tool.type,
    w,
    h,
    text: '',
    x: center(start.x + (Math.abs(dx) < 4 ? 0 : (Math.sign(dx) * w) / 2)),
    y: center(start.y + (Math.abs(dy) < 4 ? 0 : (Math.sign(dy) * h) / 2)),
  }
}

export function targetAt(notes: Note[], point: Point) {
  return [...notes]
    .reverse()
    .find(
      (n) =>
        n.type !== 'connector' &&
        n.type !== 'frame' &&
        Math.abs(n.x - point.x) * 2 <= n.w &&
        Math.abs(n.y - point.y) * 2 <= n.h,
    )
}

function inside(frame: Box, note: Box) {
  return (
    Math.abs(frame.x - note.x) * 2 + note.w <= frame.w &&
    Math.abs(frame.y - note.y) * 2 + note.h <= frame.h
  )
}

// Freeze frame contents at pointer-down. Connectors follow their endpoints.
export function members(notes: Note[], ids: string[]) {
  const chosen = new Set(ids)
  const frames = notes.filter((n) => chosen.has(n.id) && n.type === 'frame')
  return notes.filter((n) => !n.from && (chosen.has(n.id) || frames.some((f) => inside(f, n))))
}

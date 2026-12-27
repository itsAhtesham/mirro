import { coordinateLimit, maxDimension, type Note, type Patch } from '@mirro/crdt'

export type Point = { x: number; y: number }
export type Camera = Point & { scale: number }
export type Box = Point & { w: number; h: number }
export const initialCamera = { x: 0, y: 0, scale: 1 }
export const minCanvasDimension = 80
export const corners = ['nw', 'ne', 'sw', 'se'] as const
export type Corner = (typeof corners)[number]

function clamp(value: number, low: number, high: number) {
  return Math.max(low, Math.min(high, value))
}

// Screen points and camera translation are relative to the viewport centre.
export function toBoard(view: Camera, point: Point) {
  return { x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale }
}

export function zoom(view: Camera, anchor: Point, factor: number) {
  const fixed = toBoard(view, anchor)
  const scale = clamp(view.scale * factor, Math.min(view.scale, 0.1), 4)
  return { x: anchor.x - fixed.x * scale, y: anchor.y - fixed.y * scale, scale }
}

export function fit(notes: Box[], width: number, height: number): Camera {
  if (!notes.length) return initialCamera
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (const note of notes) {
    left = Math.min(left, note.x - note.w / 2)
    right = Math.max(right, note.x + note.w / 2)
    top = Math.min(top, note.y - note.h / 2)
    bottom = Math.max(bottom, note.y + note.h / 2)
  }
  const scale = Math.min(
    1,
    Math.max(1, width - 80) / (right - left),
    Math.max(1, height - 80) / (bottom - top),
  )
  return { x: (-(left + right) * scale) / 2, y: (-(top + bottom) * scale) / 2, scale }
}

export function marquee(start: Point, end: Point): Box {
  return {
    x: (start.x + end.x) / 2,
    y: (start.y + end.y) / 2,
    w: Math.abs(start.x - end.x),
    h: Math.abs(start.y - end.y),
  }
}

// Include nearby controls and shadows so objects appear before reaching the edge.
export function paintBounds(view: Camera, width: number, height: number): Box {
  const padding = 144
  return {
    ...toBoard(view, { x: 0, y: 0 }),
    w: (width + 2 * padding) / view.scale,
    h: (height + 2 * padding) / view.scale,
  }
}

export function intersects(a: Box, b: Box) {
  return Math.abs(a.x - b.x) * 2 <= a.w + b.w && Math.abs(a.y - b.y) * 2 <= a.h + b.h
}

export function placement(view: Camera, notes: Note[]) {
  const center = toBoard(view, { x: 0, y: 0 })
  const x = Math.round(clamp(center.x, -coordinateLimit, coordinateLimit))
  const y = Math.round(clamp(center.y, -coordinateLimit, coordinateLimit))
  // Offset only a new creation. Remote notes always retain their stored position.
  const offset = Math.round(260 / Math.max(1, view.scale))
  const candidates = [
    { x, y },
    { x: x + offset, y },
    { x: x - offset, y },
    { x, y: y + 42 },
    { x, y: y - 42 },
  ]
  for (const point of candidates) {
    if (
      Math.abs(point.x) <= coordinateLimit &&
      Math.abs(point.y) <= coordinateLimit &&
      !notes.some((n) => n.x === point.x && n.y === point.y)
    )
      return point
  }
  return { x, y }
}

// Apply the same bounded delta to every member so a group stays together.
export function move(notes: Note[], delta: Point) {
  let dx = Math.round(delta.x),
    dy = Math.round(delta.y)
  for (const n of notes) {
    dx = clamp(dx, -coordinateLimit - n.x, coordinateLimit - n.x)
    dy = clamp(dy, -coordinateLimit - n.y, coordinateLimit - n.y)
  }
  const patches = new Map<string, Patch>()
  for (const n of notes) {
    const patch: Patch = {}
    if (dx) patch.x = n.x + dx
    if (dy) patch.y = n.y + dy
    if (dx || dy) patches.set(n.id, patch)
  }
  return patches
}

// Note positions are centres. Move the centre by half of the actual edge travel.
export function resize(note: Box, corner: Corner, delta: Point) {
  const patch: Patch = {}
  function axis(position: number, size: number, distance: number, sign: number) {
    const room = 2 * (coordinateLimit - sign * position)
    const next = clamp(
      size + sign * Math.round(distance),
      // An API-created object can already be smaller than the drawing handles allow.
      Math.min(size, minCanvasDimension),
      Math.min(maxDimension, size + room),
    )
    return { size: next, position: position + (sign * (next - size)) / 2 }
  }
  const horizontal = axis(note.x, note.w, delta.x, corner.endsWith('e') ? 1 : -1)
  const vertical = axis(note.y, note.h, delta.y, corner.startsWith('s') ? 1 : -1)
  if (horizontal.size !== note.w) {
    patch.x = horizontal.position
    patch.w = horizontal.size
  }
  if (vertical.size !== note.h) {
    patch.y = vertical.position
    patch.h = vertical.size
  }
  return patch
}

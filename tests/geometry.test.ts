import { drawing, members, tools } from '../apps/web/src/board/tools.js'
import { expect, it } from 'vitest'
import { coordinateLimit, maxDimension, notePatch, type Note } from '../packages/crdt/src/index.js'
import {
  fit,
  initialCamera,
  intersects,
  paintBounds,
  marquee,
  move,
  placement,
  resize,
  toBoard,
  zoom,
} from '../apps/web/src/board/geometry.js'

const note: Note = { id: 'a', type: 'sticky', text: '', x: 24, y: -30, w: 200, h: 160 }

it('keeps the board point under the cursor fixed even when zoom hits its limit', () => {
  const anchor = { x: 210, y: -75 }
  const camera = { x: -65, y: 50, scale: 0.5 }
  for (const factor of [2, 0.001, 100]) {
    expect(toBoard(zoom(camera, anchor, factor), anchor)).toEqual(toBoard(camera, anchor))
  }
})

it('fits distant notes and keeps the first zoom step continuous at overview scale', () => {
  const distant = [
    { ...note, x: -coordinateLimit },
    { ...note, x: coordinateLimit },
  ]
  const camera = fit(distant, 640, 480)
  expect(camera.scale).toBeLessThan(0.1)
  expect(zoom(camera, { x: 0, y: 0 }, 1.25).scale).toBeCloseTo(camera.scale * 1.25)
  for (const n of distant) expect((Math.abs(n.x) + n.w / 2) * camera.scale).toBeLessThanOrEqual(281)
  expect(fit([], 300, 300)).toEqual(initialCamera)
})

it('selects by intersection in either drag direction', () => {
  const start = { x: 124, y: 50 },
    end = { x: 180, y: 92 }
  expect(marquee(start, end)).toEqual(marquee(end, start))
  expect(intersects(note, marquee(start, end))).toBe(true)
  expect(intersects(note, marquee({ ...start, x: 125 }, end))).toBe(false)
})

it('keeps click defaults and the canvas drag minimum for new drawings', () => {
  const start = { x: 0, y: 0 }
  for (const tool of tools) {
    expect(drawing(tool, start, start)).toMatchObject({ w: tool.w, h: tool.h })
    expect(drawing(tool, start, { x: 20, y: 12 })).toMatchObject({ w: 80, h: 80 })
  }
})

it('keeps the opposite corner fixed at minimum size and omits untouched axes', () => {
  expect(resize(note, 'nw', { x: 234, y: 400 })).toEqual({
    x: 84,
    y: 10,
    w: 80,
    h: 80,
  })
  expect(resize(note, 'se', { x: 3000, y: 0 })).toEqual({ x: 924, w: maxDimension })
  expect(resize({ ...note, x: coordinateLimit }, 'ne', { x: 5, y: 0 })).toEqual({})
  expect(resize({ ...note, w: 100, h: 40 }, 'se', { x: 10, y: 0 })).toEqual({ x: 29, w: 110 })
})

it('limits group motion at the first boundary and skips empty edits', () => {
  const group = [note, { ...note, id: 'b', x: coordinateLimit - 1.5 }]
  const patches = move(group, { x: 24, y: 0 })
  expect(patches.get('a')).toEqual({ x: 25.5 })
  expect(patches.get('b')).toEqual({ x: coordinateLimit })
  for (const patch of patches.values()) expect(notePatch.safeParse(patch).success).toBe(true)
  expect(move(group, { x: 0.2, y: 0 }).size).toEqual(0)
})

it('places a new note near the visible centre after pan and zoom', () => {
  const camera = { x: -48, y: 60, scale: 2 }
  expect(placement(camera, [])).toEqual({ x: 24, y: -30 })
  expect(placement(camera, [note])).toEqual({ x: 154, y: -30 })
})

it('includes fully enclosed frame children only once and excludes partial overlap', () => {
  const frame: Note = { ...note, id: 'frame', type: 'frame', w: 400, h: 400 }
  const partial = { ...note, id: 'partial', x: note.x + 170 }
  const link: Note = { ...note, id: 'link', type: 'connector', from: note.id, to: partial.id }
  expect(members([frame, note, partial, link], [frame.id, note.id, link.id])).toEqual([frame, note])
})

it('includes crossing lines and a screen-scaled margin after pan and zoom', () => {
  const view = { x: -600, y: 200, scale: 2 }
  const bounds = paintBounds(view, 800, 600)
  const start = { x: -200, y: -100, w: 100, h: 80 }
  const end = { ...start, x: 800 }
  expect(intersects(start, bounds)).toBe(false)
  expect(intersects(end, bounds)).toBe(false)
  expect(intersects({ x: 300, y: -100, w: 900, h: 0 }, bounds)).toBe(true)
  expect(intersects({ ...start, x: 550 }, bounds)).toBe(true)
  expect(intersects({ ...start, x: 550 }, paintBounds({ ...view, scale: 4 }, 800, 600))).toBe(false)
})

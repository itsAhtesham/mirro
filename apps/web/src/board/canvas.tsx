import { Facilitator, type AssistantAccess } from './ai-panel.js'
import { Presence } from './presence.js'
import { tools, drawing, members, targetAt, type Tool } from './tools.js'
import type { Drawing } from './requests.js'
import { Lines } from './lines.js'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
  type ReactNode,
  type Dispatch,
  type SetStateAction,
} from 'react'
import { resolveLinks, type Note } from '@mirro/crdt'
import type { BoardClient } from './client.js'
import { Sticky } from './sticky.js'
import {
  fit,
  corners,
  intersects,
  paintBounds,
  marquee,
  move,
  resize,
  toBoard,
  zoom,
  type Camera,
  type Corner,
  type Point,
} from './geometry.js'

type Action =
  | { kind: 'draw'; tool: Tool; source: Note | undefined }
  | { kind: 'pan' }
  | { kind: 'select'; previous: string[] }
  | { kind: 'move'; notes: Note[] }
  | { kind: 'resize'; note: Note; corner: Corner }

type Drag = { pointer: number; start: Point; end: Point; view: Camera; action: Action }
type Props = {
  ai?: AssistantAccess | undefined
  client: BoardClient
  canDraw: boolean
  canUndo: boolean
  canRedo: boolean
  create: (input: Drawing) => Promise<void>
  canAdd: boolean
  retry: boolean
  onSticky: () => void
  notes: Note[]
  editable: boolean
  pickObject?: ((id: string) => void) | undefined
  children: ReactNode
  view: Camera
  setView: Dispatch<SetStateAction<Camera>>
}

function displacement(start: Point, end: Point, scale = 1) {
  return { x: (end.x - start.x) / scale, y: (end.y - start.y) / scale }
}

function preview({ start, end, view, action }: Drag) {
  const delta = displacement(start, end, view.scale)
  if (action.kind === 'move') return move(action.notes, delta)
  if (action.kind === 'resize') {
    const patch = resize(action.note, action.corner, delta)
    if (Object.keys(patch).length) return new Map([[action.note.id, patch]])
  }
}

function pinch(a: Point, b: Point) {
  return {
    center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
  }
}

export function Canvas({
  client,
  ai,
  canDraw,
  canUndo,
  canRedo,
  create,
  canAdd,
  retry,
  onSticky,
  notes,
  editable,
  children,
  pickObject,
  view,
  setView,
}: Props) {
  const surface = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = surface.current
    if (!element) return
    const measure = () => {
      setSize({ width: element.clientWidth, height: element.clientHeight })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const [tool, setTool] = useState<Tool>()
  const [source, setSource] = useState<Note>()
  function choose(next?: Tool) {
    cancel()
    setTool(next)
    setSource(undefined)
    setHand(false)
    select([])
    surface.current?.focus({ preventScroll: true })
  }
  const [hand, setHand] = useState(false)
  const [space, setSpace] = useState(false)
  const [selection, select] = useState<string[]>([])
  const [drag, setDrag] = useState<Drag>()
  const touches = useRef(new Map<number, Point>())
  const panning = hand || space
  const dragging = drag !== undefined

  function cancel() {
    setDrag(undefined)
    touches.current.clear()
    setSpace(false)
  }
  useEffect(() => {
    window.addEventListener('blur', cancel)
    return () => window.removeEventListener('blur', cancel)
  }, [])
  useEffect(() => {
    if (!editable) {
      cancel()
      setTool(undefined)
      setSource(undefined)
    }
  }, [editable])

  useEffect(() => {
    const element = surface.current
    if (!element) return
    // React's wheel listener is passive. Pinch on a trackpad must zoom only the board.
    function wheel(event: WheelEvent) {
      if (
        event.target instanceof HTMLTextAreaElement &&
        !event.ctrlKey &&
        event.target.scrollHeight > event.target.clientHeight
      )
        return
      event.preventDefault()
      if (!element || dragging || touches.current.size) return
      const point = relative(element, event)
      const units = event.deltaMode === 1 ? 16 : 1
      setView((current) => zoom(current, point, Math.exp(-event.deltaY * units * 0.002)))
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [dragging, setView])

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 && event.button !== 1) return
    if (drag && event.pointerType !== 'touch') return
    const element = event.currentTarget
    const point = relative(element, event)
    const target = event.target
    if (!(target instanceof Element)) return
    const noteId = target.closest('[data-note]')?.getAttribute('data-note')
    const note = noteId && notes.find((n) => n.id === noteId)
    if (pickObject && note && event.button === 0) {
      event.preventDefault()
      choose()
      select([note.id])
      pickObject(note.id)
      return
    }
    const corner = target.closest('[data-corner]')?.getAttribute('data-corner')
    const pan = panning || event.button === 1 || (event.pointerType === 'touch' && !note && !tool)
    if (event.pointerType === 'touch') {
      if (touches.current.size >= 2) return
      touches.current.set(event.pointerId, point)
      if (touches.current.size === 2) {
        setDrag(undefined)
        element.setPointerCapture(event.pointerId)
        return
      }
    }
    let action: Action
    if (pan) action = { kind: 'pan' }
    else if (tool && editable && canDraw) {
      action = {
        kind: 'draw',
        tool,
        source:
          source ?? (note && note.type !== 'connector' && note.type !== 'frame' ? note : undefined),
      }
    } else if (note) {
      if (target.closest('.cycle')) return
      if (corner && editable && isCorner(corner)) action = { kind: 'resize', note, corner }
      else if (event.shiftKey) {
        event.preventDefault()
        element.focus({ preventScroll: true })
        select(
          selection.includes(note.id)
            ? selection.filter((id) => id !== note.id)
            : [...selection, note.id],
        )
        return
      } else {
        if (!selection.includes(note.id) || target instanceof HTMLTextAreaElement) select([note.id])
        if (target instanceof HTMLTextAreaElement || !editable || note.from) return
        action = {
          kind: 'move',
          notes: members(notes, selection.includes(note.id) ? selection : [note.id]),
        }
      }
    } else action = { kind: 'select', previous: event.shiftKey ? selection : [] }
    event.preventDefault()
    const focus = target.closest('button') ?? element
    focus.focus({ preventScroll: true })
    element.setPointerCapture(event.pointerId)
    setDrag({ pointer: event.pointerId, start: point, end: point, view, action })
  }

  function update(event: PointerEvent<HTMLDivElement>) {
    const end = relative(event.currentTarget, event)
    client.cursor(toBoard(view, end))
    if (touches.current.has(event.pointerId)) {
      const [a, b] = touches.current.values()
      touches.current.set(event.pointerId, end)
      const [c, d] = touches.current.values()
      if (a && b && c && d) {
        const before = pinch(a, b),
          after = pinch(c, d)
        const delta = displacement(before.center, after.center)
        setView((current) => {
          const next = zoom(current, before.center, after.distance / before.distance)
          return { ...next, x: next.x + delta.x, y: next.y + delta.y }
        })
        return
      }
    }
    if (drag?.pointer !== event.pointerId) return
    if (drag.action.kind === 'pan') {
      const delta = displacement(drag.start, end)
      setView({ ...view, x: drag.view.x + delta.x, y: drag.view.y + delta.y })
    } else setDrag({ ...drag, end })
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    touches.current.delete(event.pointerId)
    if (drag?.pointer !== event.pointerId) return
    setDrag(undefined)
    const end = relative(event.currentTarget, event)
    if (drag.action.kind === 'draw' && editable && canDraw) {
      const { tool, source } = drag.action
      const start = toBoard(drag.view, drag.start)
      const stop = toBoard(drag.view, end)
      const input = drawing(tool, start, stop)
      if (tool.type === 'connector' && source) {
        const target = targetAt(notes, stop)
        if (!target || target.id === source.id) {
          setSource(source)
          return
        }
        input.from = source.id
        input.to = target.id
      }
      choose()
      void create(input)
    } else if (drag.action.kind === 'select') {
      const box = marquee(toBoard(drag.view, drag.start), toBoard(drag.view, end))
      const hits = box.w || box.h ? notes.filter((n) => intersects(n, box)).map((n) => n.id) : []
      select([...new Set([...drag.action.previous, ...hits])])
    } else if (editable) {
      client.gesture(preview({ ...drag, end }) ?? new Map())
    }
  }

  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      choose()
      return
    }
    if (event.target instanceof HTMLTextAreaElement || drag || event.nativeEvent.isComposing) return
    if (event.code === 'Space') {
      if (event.target instanceof Element && event.target.closest('.cycle')) return
      event.preventDefault()
      setSpace(true)
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault()
      if (editable && (event.shiftKey ? canRedo : canUndo)) client.reverse(event.shiftKey)
      return
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const key = event.key.toUpperCase()
    if (key === 'V') choose()
    if (key === 'H') {
      choose()
      setHand(true)
    }
    if (canDraw && editable) {
      if (key === 'S' && !event.repeat) {
        choose()
        onSticky()
      }
      const next = tools.find((t) => t.key === key)
      if (next) choose(next)
    }
    const step = event.shiftKey ? 30 : 5
    const arrows: Record<string, Point> = {
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
    }
    const delta = arrows[event.key]
    if (!delta || !(event.target instanceof Element)) return
    event.preventDefault()
    if (panning || !editable || !selection.length) {
      setView({ ...view, x: view.x - delta.x * 5, y: view.y - delta.y * 5 })
      return
    }
    const corner = event.target.getAttribute('data-corner')
    if (corner && isCorner(corner)) {
      const note = notes.find((n) => n.id === selection[0])
      if (note) {
        const patch = resize(note, corner, delta)
        if (Object.keys(patch).length) client.edit(note.id, patch)
      }
    } else {
      client.gesture(move(members(notes, selection), delta))
    }
  }

  const patches = drag && preview(drag)
  const box = drag?.action.kind === 'select' && marquee(drag.start, drag.end)
  const scene = patches
    ? resolveLinks(
        notes.map((note) => {
          const patch = patches.get(note.id)
          return {
            ...note,
            x: patch?.x ?? note.x,
            y: patch?.y ?? note.y,
            w: patch?.w ?? note.w,
            h: patch?.h ?? note.h,
          }
        }),
      )
    : notes
  // Project connectors against the entire preview, even if both ends are offscreen.
  const objects = useMemo(() => new Map(scene.map((n) => [n.id, n])), [scene])
  const bounds = paintBounds(view, size.width, size.height)
  const selectedIds = useMemo(() => new Set(selection), [selection])
  // Keep the active editor and captured grip mounted throughout a gesture.
  function visible(note: Note) {
    return selectedIds.has(note.id) || intersects(note, bounds)
  }
  const connectors = scene.filter((n) => n.type === 'connector' && visible(n))
  const sketch =
    drag?.action.kind === 'draw'
      ? drawing(drag.action.tool, toBoard(drag.view, drag.start), toBoard(drag.view, drag.end))
      : undefined
  const tip =
    drag?.action.kind === 'draw' && drag.action.tool.type === 'connector'
      ? toBoard(drag.view, drag.end)
      : undefined
  const target = tip && targetAt(notes, tip)
  const first = drag?.action.kind === 'draw' ? drag.action.source : source
  const stacks = useMemo(() => {
    const byPosition = new Map<string, string[]>()
    for (const n of notes) {
      if (n.type === 'connector' || n.type === 'frame') continue
      const key = n.x + ',' + n.y
      const stack = byPosition.get(key)
      if (stack) stack.push(n.id)
      else byPosition.set(key, [n.id])
    }
    return byPosition
  }, [notes])
  const spacing = 24 * view.scale * (view.scale < 0.5 ? 4 : 1)
  return (
    <div className="canvas-area">
      <div
        className="workspace"
        data-object-count={notes.length}
        aria-label="Whiteboard"
        role="region"
        tabIndex={0}
        ref={surface}
        data-pan={panning}
        data-tool={tool?.type}
        style={{
          backgroundPosition: `calc(50% + ${view.x}px) calc(50% + ${view.y}px)`,
          backgroundSize: `${spacing}px ${spacing}px`,
        }}
        onPointerDown={begin}
        onPointerMove={update}
        onPointerLeave={() => client.cursor(null)}
        onPointerUp={finish}
        onPointerCancel={cancel}
        onLostPointerCapture={(e) => {
          if (drag?.pointer === e.pointerId && e.target === e.currentTarget) cancel()
        }}
        onKeyDown={keyboard}
        onKeyUp={(e) => {
          if (e.code === 'Space') setSpace(false)
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setSpace(false)
        }}
      >
        {children}
        <Presence client={client} view={view} />
        <div
          className="scene"
          style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.scale})` }}
        >
          <Lines
            connectors={connectors}
            objects={objects}
            selected={selection}
            select={select}
            scale={view.scale}
          />
          {tip && drag ? (
            <svg className="links" aria-hidden="true">
              <line
                x1={first?.x ?? toBoard(drag.view, drag.start).x}
                y1={first?.y ?? toBoard(drag.view, drag.start).y}
                x2={tip.x}
                y2={tip.y}
                stroke="#4338ca"
                strokeDasharray="6 4"
                strokeWidth={2 / view.scale}
              />
            </svg>
          ) : (
            sketch && (
              <div
                className="sketch-box"
                data-kind={sketch.type}
                style={{ width: sketch.w, height: sketch.h, left: sketch.x, top: sketch.y }}
              />
            )
          )}
          {notes
            .filter((note) => note.type !== 'connector')
            .map((note, index) => {
              if (!visible(objects.get(note.id) ?? note)) return null
              const stack = stacks.get(note.x + ',' + note.y) ?? []
              const next =
                stack.length > 1 ? stack[(stack.indexOf(note.id) + 1) % stack.length] : undefined
              return (
                <Sticky
                  key={note.id}
                  colorIndex={index % 3}
                  note={note}
                  patch={patches?.get(note.id)}
                  scale={view.scale}
                  selected={
                    selectedIds.has(note.id) || first?.id === note.id || target?.id === note.id
                  }
                  single={!tool && selection.length === 1}
                  editable={editable}
                  stackSize={stack.length}
                  cycle={() => {
                    if (next) {
                      select([next])
                      surface.current?.focus({ preventScroll: true })
                    }
                  }}
                  focus={() => {
                    if (!selection.includes(note.id)) select([note.id])
                  }}
                  watchSelection={(capture) => {
                    client.beforeRemoteEdit = capture
                  }}
                  change={(patch) => client.edit(note.id, patch)}
                />
              )
            })}
        </div>
        {box && (
          <div
            className="marquee"
            style={{
              left: `calc(50% + ${box.x}px)`,
              top: `calc(50% + ${box.y}px)`,
              width: box.w,
              height: box.h,
            }}
          />
        )}
      </div>
      {editable && (
        <div className="drawing-tools" role="group" aria-label="Drawing tools">
          <button
            aria-keyshortcuts="V"
            aria-pressed={!tool && !hand}
            onClick={() => choose()}
            title="Select (V)"
          >
            Select
          </button>
          <button
            disabled={!canAdd}
            className="add-note"
            title="Sticky note (S)"
            aria-keyshortcuts="S"
            onClick={() => {
              choose()
              onSticky()
            }}
          >
            {retry ? 'Retry note' : '＋ Sticky note'}
          </button>
          {tools.map((t) => (
            <button
              disabled={!canDraw}
              key={t.type}
              title={t.label + ' (' + t.key + ')'}
              aria-label={t.label}
              aria-keyshortcuts={t.key}
              aria-pressed={tool === t}
              onClick={() => choose(tool === t ? undefined : t)}
            >
              {t.label}
            </button>
          ))}
          <button
            aria-label="Undo"
            title="Undo (Ctrl/⌘ Z)"
            disabled={!canUndo}
            onClick={() => {
              surface.current?.focus({ preventScroll: true })
              client.reverse(false)
            }}
          >
            ↶
          </button>
          <button
            aria-label="Redo"
            title="Redo (Ctrl/⌘ Shift Z)"
            disabled={!canRedo}
            onClick={() => {
              surface.current?.focus({ preventScroll: true })
              client.reverse(true)
            }}
          >
            ↷
          </button>
        </div>
      )}
      {tool && (
        <div className="tool-tip" role="status">
          {tool.type === 'connector'
            ? source
              ? 'Choose the other shape'
              : 'Drag between shapes or click two shapes'
            : 'Click or drag to place ' + tool.label.toLowerCase()}
        </div>
      )}
      {ai && (
        <Facilitator
          {...ai}
          stickies={notes
            .filter((note) => note.type === 'sticky' && selectedIds.has(note.id))
            .map((note) => note.id)}
          focus={(ids) => {
            const panel = surface.current
            if (!panel) return
            const found = new Set(ids)
            const group = notes.filter((note) => found.has(note.id))
            if (!group.length) return
            setView(fit(group, panel.clientWidth, panel.clientHeight))
            select(group.map((note) => note.id))
          }}
        />
      )}
      <div className="canvas-tools" role="group" aria-label="Canvas controls">
        <button
          aria-keyshortcuts="H"
          aria-pressed={hand}
          onClick={() => {
            setTool(undefined)
            setSource(undefined)
            setHand(!hand)
            surface.current?.focus({ preventScroll: true })
          }}
          title="Pan with the hand tool or hold Space"
        >
          Hand
        </button>
        <button aria-label="Zoom out" onClick={() => setView(zoom(view, { x: 0, y: 0 }, 1 / 1.25))}>
          −
        </button>
        <button
          aria-label="Reset zoom"
          onClick={() => setView(zoom(view, { x: 0, y: 0 }, 1 / view.scale))}
        >
          {Math.round(view.scale * 100)}%
        </button>
        <button aria-label="Zoom in" onClick={() => setView(zoom(view, { x: 0, y: 0 }, 1.25))}>
          +
        </button>
        <button
          aria-label="Fit content"
          onClick={() => {
            const el = surface.current
            if (el) setView(fit(notes, el.clientWidth, el.clientHeight))
          }}
        >
          Fit
        </button>
      </div>
    </div>
  )
}

function relative(element: HTMLElement, event: PointEvent) {
  const rect = element.getBoundingClientRect()
  return {
    x: event.clientX - rect.left - rect.width / 2,
    y: event.clientY - rect.top - rect.height / 2,
  }
}
type PointEvent = Pick<MouseEvent, 'clientX' | 'clientY'>
function isCorner(value: string): value is Corner {
  return corners.some((corner) => corner === value)
}

import { useRef, useState } from 'react'
import type { Note, Patch } from '@mirro/crdt'

interface Props {
  note: Note
  editable: boolean
  change: (changes: Patch) => void
}

export function Sticky({ note, editable, change }: Props) {
  const drag = useRef<{ x: number; y: number } | null>(null)
  const [preview, setPreview] = useState<{ x: number; y: number } | null>(null)
  const { x, y } = preview ?? note
  return (
    <article
      data-note={note.id}
      data-x={x}
      data-y={y}
      className="sticky"
      style={{
        width: note.w,
        height: note.h,
        left: `calc(50% + ${x}px)`,
        top: `calc(50% + ${y}px)`,
      }}
    >
      <button
        className="grip"
        aria-label="Move note"
        title="Drag to move or use arrow keys"
        disabled={!editable}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          drag.current = { x: event.clientX - note.x, y: event.clientY - note.y }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (drag.current)
            setPreview({
              x: Math.round(event.clientX - drag.current.x),
              y: Math.round(event.clientY - drag.current.y),
            })
        }}
        onPointerUp={() => {
          if (preview && editable) change(preview)
          drag.current = null
          setPreview(null)
        }}
        onPointerCancel={() => {
          drag.current = null
          setPreview(null)
        }}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 30 : 5
          const moves: Record<string, Patch> = {
            ArrowUp: { y: y - step },
            ArrowDown: { y: y + step },
            ArrowLeft: { x: x - step },
            ArrowRight: { x: x + step },
          }
          const move = moves[event.key]
          if (move) {
            event.preventDefault()
            change(move)
          }
        }}
      >
        <span aria-hidden="true" />
      </button>
      <textarea
        aria-label="Sticky note"
        placeholder="Write an idea…"
        maxLength={4096}
        readOnly={!editable}
        value={note.text}
        onChange={(event) => change({ text: event.target.value })}
      />
    </article>
  )
}

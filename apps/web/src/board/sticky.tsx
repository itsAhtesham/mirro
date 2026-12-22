import { useLayoutEffect, useRef, useState } from 'react'
import type { BoardClient } from './client.js'
import { textLimit, type Board, type Note, type Patch } from '@mirro/crdt'

interface Props {
  note: Note
  editable: boolean
  watchSelection: (capture: BoardClient['beforeRemoteEdit']) => void
  change: (changes: Patch) => string | undefined
}

export function Sticky({ note, editable, change, watchSelection }: Props) {
  const [inputError, setInputError] = useState<string>()
  const editor = useRef<HTMLTextAreaElement>(null)
  const selection = useRef<ReturnType<Board['anchorSelection']> | null>(null)
  const direction = useRef<HTMLTextAreaElement['selectionDirection']>('none')
  function remember(anchor: Board['anchorSelection']) {
    const input = editor.current
    // Several frames can arrive before React renders the first one.
    if (!input || selection.current) return
    selection.current = anchor(note.id, input.selectionStart, input.selectionEnd)
    direction.current = input.selectionDirection
  }

  useLayoutEffect(() => {
    const input = editor.current
    const range = selection.current?.()
    selection.current = null
    if (!input || document.activeElement !== input) return
    if (range) input.setSelectionRange(range.start, range.end, direction.current)
  }, [note])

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
        ref={editor}
        maxLength={textLimit}
        onFocus={() => watchSelection(remember)}
        onBlur={() => watchSelection(null)}
        readOnly={!editable}
        value={note.text}
        onChange={(event) => setInputError(change({ text: event.currentTarget.value }))}
      />
      {inputError && <small role="alert">{inputError}</small>}
      {!inputError && editable && note.text.length > textLimit && (
        <small>Merged text exceeds {textLimit}. Shorten it to keep typing.</small>
      )}
    </article>
  )
}

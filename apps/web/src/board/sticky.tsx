import { useLayoutEffect, useRef, useState } from 'react'
import { corners, minCanvasDimension } from './geometry.js'
import type { BoardClient } from './client.js'
import { textLimit, type Board, type Note, type Patch } from '@mirro/crdt'

interface Props {
  colorIndex: number
  note: Note
  patch: Patch | undefined
  scale: number
  selected: boolean
  single: boolean
  stackSize: number
  cycle: () => void
  focus: () => void
  editable: boolean
  watchSelection: (capture: BoardClient['beforeRemoteEdit']) => void
  change: (changes: Patch) => string | undefined
}

export function Sticky({
  colorIndex,
  note,
  patch,
  scale,
  selected,
  single,
  stackSize,
  cycle,
  focus,
  editable,
  change,
  watchSelection,
}: Props) {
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

  const { x, y, w, h = note.h } = { ...note, ...patch }
  return (
    <article
      data-note={note.id}
      data-compact={h < minCanvasDimension}
      data-color={colorIndex}
      data-x={x}
      data-y={y}
      data-selected={selected}
      data-type={note.type}
      className="sticky"
      style={{ width: w, height: h, left: x, top: y }}
    >
      <button
        className="grip"
        aria-label={
          editable ? (note.type === 'sticky' ? 'Move note' : 'Move ' + note.type) : 'Select note'
        }
        title="Shift-click to select more notes"
        aria-pressed={selected}
        onFocus={focus}
      >
        <span aria-hidden="true" />
      </button>
      <textarea
        aria-label={
          note.type === 'sticky'
            ? 'Sticky note'
            : note.type === 'text'
              ? 'Text'
              : note.type + ' label'
        }
        placeholder={
          note.type === 'sticky'
            ? 'Write an idea…'
            : note.type === 'frame'
              ? 'Frame title'
              : note.type === 'text'
                ? 'Type here…'
                : ''
        }
        ref={editor}
        maxLength={textLimit}
        onFocus={() => {
          focus()
          watchSelection(remember)
        }}
        onBlur={() => watchSelection(null)}
        readOnly={!editable}
        value={note.text}
        onChange={(event) => setInputError(change({ text: event.currentTarget.value }))}
      />
      {inputError && <small role="alert">{inputError}</small>}
      {!inputError && editable && note.text.length > textLimit && (
        <small>Merged text exceeds {textLimit}. Shorten it to keep typing.</small>
      )}
      {stackSize > 1 && (
        <button
          className="cycle"
          aria-label={`Next overlapping note of ${stackSize}`}
          style={{ transform: `translate(-50%,-100%) scale(${1 / scale})` }}
          onClick={cycle}
        >
          {stackSize} stacked ↻
        </button>
      )}
      {selected &&
        single &&
        editable &&
        corners.map((corner) => (
          <button
            key={corner}
            className="handle"
            data-corner={corner}
            aria-label={`Resize ${corner}`}
            style={{ transform: `translate(-50%,-50%) scale(${1 / scale})` }}
            title="Drag to resize or use arrow keys"
          />
        ))}
    </article>
  )
}

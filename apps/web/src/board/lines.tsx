import { endpoints, type Note } from '@mirro/crdt'

type Props = {
  objects: Map<string, Note>
  selected: string[]
  select: (ids: string[]) => void
  scale: number
}

export function Lines({ objects, selected, select, scale }: Props) {
  return (
    <svg className="links" aria-label="Connectors">
      {[...objects.values()]
        .filter((n) => n.type === 'connector')
        .map((note) => {
          const { start, end } = endpoints(note, objects)
          const active = selected.includes(note.id)
          return (
            <g
              key={note.id}
              data-note={note.id}
              data-type="connector"
              data-selected={active}
              tabIndex={0}
              role="button"
              aria-label={note.text || 'Connection'}
              aria-pressed={active}
              onFocus={() => select([note.id])}
            >
              <line
                x1={start.x}
                y1={start.y}
                x2={end.x}
                y2={end.y}
                strokeWidth={16 / scale}
                stroke="transparent"
              />
              <line
                className="wire"
                x1={start.x}
                y1={start.y}
                x2={end.x}
                y2={end.y}
                strokeWidth={2.5 / scale}
              />
              {[start, end].map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={4 / scale} />
              ))}
              {note.text && (
                <text x={note.x} y={note.y - 8}>
                  {note.text}
                </text>
              )}
            </g>
          )
        })}
    </svg>
  )
}

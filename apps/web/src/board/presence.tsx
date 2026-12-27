import { useEffect, useState } from 'react'
import type { BoardClient } from './client.js'
import type { Camera } from './geometry.js'

const colors = ['#9f2955', '#097366', '#5845bf', '#99450b', '#145ca1']

// Cursor messages bypass the document render path and never enter undo history.
export function Presence({ client, view }: { client: BoardClient; view: Camera }) {
  const [peers, setPeers] = useState(() => client.listPeers())
  useEffect(() => {
    client.onPeers = setPeers
    setPeers(client.listPeers())
    return () => {
      client.onPeers = null
    }
  }, [client])
  return (
    <>
      {peers.length > 0 && (
        <div className="peers" aria-label="Other participants">
          {peers.map((p) => (
            <span key={p.id} data-peer={p.id}>
              {p.name}
            </span>
          ))}
        </div>
      )}
      {peers.map(({ point, id, name }) => {
        if (!point) return null
        const color = colors[id.charCodeAt(0) % colors.length] ?? '#5845bf'
        const x = view.x + point.x * view.scale,
          y = view.y + point.y * view.scale
        return (
          <div
            aria-hidden="true"
            className="live-cursor"
            key={id}
            data-cursor={id}
            style={{ color, transform: `translate(${x}px,${y}px)` }}
          >
            <svg width="19" height="23" viewBox="0 0 19 23">
              <path
                fill="currentColor"
                stroke="white"
                strokeWidth="1.5"
                d="M1 1L17 13L9 14L4 21Z"
              />
            </svg>
            <span style={{ backgroundColor: color }}>{name}</span>
          </div>
        )
      })}
    </>
  )
}

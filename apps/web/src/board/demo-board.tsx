import { useEffect, useState } from 'react'
import { role } from '@mirro/crdt'
import { MirroMark } from '@mirro/ui'
import { BoardClient, type View } from './client.js'
import { Sticky } from './sticky.js'
import './style.css'

export function DemoBoard() {
  const identity = role
    .catch('viewer')
    .parse(new URLSearchParams(location.search).get('role') ?? 'owner')
  const [view, setView] = useState<View>({
    notes: [],
    editable: false,
    status: 'Connecting',
    pending: 0,
  })
  const [client] = useState(() => new BoardClient(identity, setView))
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const online = () => void client.connect()
    const offline = () => client.offline()
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    online()
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
      client.stop()
    }
  }, [client])

  async function add() {
    setAdding(true)
    setError('')
    try {
      await client.add()
    } catch {
      setError('Note creation failed. Check your connection and try again.')
    } finally {
      setAdding(false)
    }
  }

  const canAdd = view.status === 'Live' && view.editable && !adding
  return (
    <div className="board">
      <div className="board-bar">
        <div className="brand">
          <MirroMark />
          Mirro
        </div>
        <h1>Idea board</h1>
        <output data-status={view.status}>
          {view.status}
          {view.pending > 0 && ` · ${view.pending} pending`}
        </output>
        <span className="identity">{identity}</span>
      </div>
      <div className="workspace" aria-label="Whiteboard">
        {view.notes.length === 0 && (
          <div className="empty-board">
            <h2>{view.status === 'Connecting' ? 'Joining board…' : 'A blank canvas'}</h2>
            <p>
              {view.editable
                ? 'Add a sticky note to capture your first idea.'
                : 'Shared notes will appear here.'}
            </p>
          </div>
        )}
        {view.notes.map((note) => (
          <Sticky
            key={note.id}
            note={note}
            editable={view.editable}
            change={(patch) => client.edit(note.id, patch)}
          />
        ))}
      </div>
      <div className="board-footer">
        {view.status === 'Rejected' ? (
          <span role="alert">Edit rejected. Copy unsaved text before reloading.</span>
        ) : view.editable ? (
          <button className="add-note" disabled={!canAdd} onClick={add}>
            ＋ Sticky note
          </button>
        ) : (
          <span>View only</span>
        )}
        <span>
          {error ||
            (view.status === 'Offline'
              ? 'Keep this tab open. Edits will sync on reconnect.'
              : view.editable
                ? 'Drag a note by its top edge'
                : 'Local demo')}
        </span>
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'
import type { AccountSession, DemoRole } from '@mirro/shared'
import { MirroMark } from '@mirro/ui'
import { BoardClient, type View } from './client.js'
import { Sticky } from './sticky.js'
import './style.css'

type Props = { identity: DemoRole } | { identity: AccountSession; signOut: () => Promise<boolean> }

export function BoardScreen(props: Props) {
  const { identity } = props
  const [signingOut, setSigningOut] = useState(false)
  const [logoutError, setLogoutError] = useState(false)
  const demo = typeof identity === 'string'
  const [view, setView] = useState<View>({
    notes: [],
    editable: false,
    status: 'Connecting',
    pending: 0,
  })
  const [client] = useState(() => new BoardClient(identity, setView))
  const [adding, setAdding] = useState(false)
  const [creation, setCreation] = useState<'created' | 'retry' | 'denied'>('created')
  useEffect(() => {
    // Pause replay during sign-out. A failed request resumes the same draft.
    if (signingOut) return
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
  }, [client, signingOut])

  async function logout() {
    if (!('signOut' in props)) return
    if (
      (view.pending > 0 || creation === 'retry') &&
      !window.confirm('Signing out will discard any unsaved changes in this tab. Sign out anyway?')
    )
      return
    setLogoutError(false)
    setSigningOut(true)
    if (!(await props.signOut())) {
      client.offline()
      setLogoutError(true)
      setSigningOut(false)
    }
  }

  async function add() {
    setAdding(true)
    const outcome = await client.add()
    if (outcome) setCreation(outcome)
    setAdding(false)
  }

  function hint() {
    if (signingOut) return 'Signing out…'
    if (logoutError) return 'Could not confirm sign-out. Please try again.'
    if (view.status === 'Offline') return 'Keep this tab open. Edits will sync on reconnect.'
    if (!view.editable) return demo ? 'Local demo' : ''
    if (creation === 'retry') return 'Creation unconfirmed. Retry safely using the same request.'
    if (creation === 'denied') return 'The server declined this note.'
    return 'Drag a note by its top edge'
  }

  const canAdd = view.status === 'Live' && view.editable && !adding && !signingOut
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
        <span className="identity">{demo ? identity : identity.user.displayName}</span>
        {!demo && (
          <button className="logout" disabled={signingOut || adding} onClick={logout}>
            Sign out
          </button>
        )}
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
            editable={view.editable && !signingOut}
            watchSelection={(capture) => {
              client.beforeRemoteEdit = capture
            }}
            change={(patch) => client.edit(note.id, patch)}
          />
        ))}
      </div>
      <div className="board-footer">
        {view.status === 'Expired' && (
          <span role="alert">
            Session ended. Copy any unsaved text, then sign out to log in again.
          </span>
        )}
        {view.status === 'Rejected' && (
          <span role="alert">Edit rejected. Copy unsaved text before reloading.</span>
        )}
        {view.editable && (
          <button className="add-note" disabled={!canAdd} onClick={add}>
            {creation === 'retry' ? 'Retry note' : '＋ Sticky note'}
          </button>
        )}
        {!view.editable && view.status === 'Live' && <span>View only</span>}
        <span>{hint()}</span>
      </div>
    </div>
  )
}

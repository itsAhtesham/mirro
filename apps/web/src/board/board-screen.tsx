import type { Drawing } from './requests.js'
import { useEffect, useState } from 'react'
import type { AccountSession, DemoRole } from '@mirro/shared'
import { MirroMark } from '@mirro/ui'
import { BoardClient, type View } from './client.js'
import { Canvas } from './canvas.js'
import { initialCamera, placement } from './geometry.js'
import { Share } from '../workspaces/share.js'
import { workspaceApi } from '../workspaces/api.js'
import './style.css'

type Props =
  | { identity: DemoRole }
  | {
      identity: AccountSession & { board: string }
      title: string
      back: () => void
      signOut: () => Promise<boolean>
    }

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
    waitingForCreation: false,
    canUndo: false,
    canRedo: false,
    role: null,
    draft: [],
  })
  const [viewport, setViewport] = useState(initialCamera)
  const [client] = useState(() => new BoardClient(identity, setView))
  const [share, setShare] = useState(false)
  const [api] = useState(() =>
    typeof identity === 'string' ? null : workspaceApi(identity.token, () => client.expire()),
  )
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

  const unsaved = view.pending > 0 || creation === 'retry' || view.draft.length > 0
  function back() {
    if (
      'back' in props &&
      (!unsaved || window.confirm('Leaving will discard unsaved changes. Return to workspaces?'))
    )
      props.back()
  }

  async function logout() {
    if (!('signOut' in props)) return
    if (
      unsaved &&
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

  async function add(
    input: Drawing = {
      type: 'sticky',
      ...placement(viewport, view.notes),
      w: 232,
      h: 204,
      text: '',
    },
  ) {
    if (adding) return
    setAdding(true)
    const outcome = await client.add(input)
    if (outcome) setCreation(outcome)
    setAdding(false)
  }

  function hint() {
    if (signingOut) return 'Signing out…'
    if (logoutError) return 'Could not confirm sign-out. Please try again.'
    if (view.status === 'Offline') return 'Keep this tab open. Edits will sync on reconnect.'
    if (view.waitingForCreation) return 'Waiting for the new object to sync…'
    if (!view.editable) return demo ? 'Local demo' : ''
    if (creation === 'retry') return 'Creation unconfirmed. Retry safely using the same request.'
    if (creation === 'denied') return 'The server declined this note.'
    return 'Drag the top edge to move · Shift-click to select more · Hold Space to pan'
  }

  const canAdd =
    !view.waitingForCreation && view.status === 'Live' && view.editable && !adding && !signingOut
  return (
    <div className="board">
      <div className="board-bar">
        <div className="brand">
          <MirroMark />
          Mirro
        </div>
        {!demo && (
          <button className="plain" disabled={adding || signingOut} onClick={back}>
            ← Boards
          </button>
        )}
        <h1>{'title' in props ? props.title : 'Idea board'}</h1>
        <output data-status={view.status}>
          {view.status}
          {view.pending > 0 && ` · ${view.pending} pending`}
        </output>
        {!demo && view.role && <span className="board-role">{view.role}</span>}
        {api && view.role === 'owner' && view.status === 'Live' && (
          <button className="primary" onClick={() => setShare(true)}>
            Share
          </button>
        )}
        {!demo && api && share && view.role === 'owner' && view.status !== 'Expired' && (
          <Share api={api} id={identity.board} close={() => setShare(false)} />
        )}
        <span className="identity">{demo ? identity : identity.user.displayName}</span>
        {!demo && (
          <button className="logout" disabled={signingOut || adding} onClick={logout}>
            Sign out
          </button>
        )}
      </div>
      <Canvas
        client={client}
        canDraw={canAdd && creation !== 'retry'}
        create={add}
        retry={creation === 'retry'}
        canAdd={canAdd}
        onSticky={() => void add()}
        canUndo={view.canUndo && !adding && creation !== 'retry'}
        canRedo={view.canRedo && !adding && creation !== 'retry'}
        notes={view.notes}
        editable={view.editable && !signingOut}
        view={viewport}
        setView={setViewport}
      >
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
      </Canvas>
      <div className="board-footer">
        {view.status === 'Expired' && (
          <span role="alert">
            Session ended. Copy any unsaved text, then sign out to log in again.
          </span>
        )}
        {view.status === 'Rejected' && (
          <span role="alert">Edit rejected. Copy unsaved text before reloading.</span>
        )}
        {!view.editable && view.status === 'Live' && <span>View only</span>}
        {view.draft.length > 0 && (
          <details className="draft">
            <summary>Unsaved draft from before the role change</summary>
            <textarea
              aria-label="Unsaved draft"
              readOnly
              value={view.draft.map((n) => n.text).join('\n\n')}
            />
          </details>
        )}
        <span>{hint()}</span>
      </div>
    </div>
  )
}

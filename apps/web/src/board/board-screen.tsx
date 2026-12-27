import { useDiscussion } from './discussion.js'
import { Notifications } from '../workspaces/notifications.js'
import type { Drawing } from './requests.js'
import { useEffect, useState } from 'react'
import type { AccountSession, DemoRole } from '@mirro/shared'
import { MirroMark } from '@mirro/ui'
import { BoardClient, type View, type OfflineIdentity } from './client.js'
import { Canvas } from './canvas.js'
import { initialCamera, placement } from './geometry.js'
import { Versions } from './versions.js'
import { Share } from '../workspaces/share.js'
import { workspaceApi } from '../workspaces/api.js'
import './style.css'

type Props =
  | { identity: DemoRole | OfflineIdentity }
  | { identity: { token: string; board: string; evaluation: true }; leave: () => void }
  | {
      identity: AccountSession & { board: string }
      title: string
      focusThread: string | undefined
      focusComment: string | undefined
      back: () => void
      signOut: () => Promise<boolean>
    }

function SyncStatus({ status, pending, cached }: Pick<View, 'status' | 'pending' | 'cached'>) {
  const [slowSave, setSlowSave] = useState(false)
  useEffect(() => {
    if (status !== 'Saving') {
      setSlowSave(false)
      return
    }
    // Only delay the visual hint. Each keystroke still goes straight to sync.
    const timer = window.setTimeout(() => setSlowSave(true), 500)
    return () => window.clearTimeout(timer)
  }, [status])
  const briefSave = status === 'Saving' && !slowSave
  return (
    <output data-status={status} data-cached={cached} data-brief-save={briefSave}>
      {briefSave ? 'Live' : status}
      {!briefSave && pending > 0 && ` · ${pending} pending`}
    </output>
  )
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
  const [versions, setVersions] = useState(false)
  const [share, setShare] = useState(false)
  const [api] = useState(() =>
    typeof identity === 'string' || 'offlineUser' in identity
      ? null
      : workspaceApi(identity.token, () => client.expire()),
  )
  const boardId = demo ? '' : identity.board
  const connected = view.status === 'Live' || view.status === 'Saving'
  const discussion = useDiscussion({
    api,
    board: boardId,
    role: view.role ?? null,
    live: connected,
    notes: view.notes,
    view: viewport,
    setView: setViewport,
    focus:
      'focusThread' in props && props.focusThread
        ? { threadId: props.focusThread, commentId: props.focusComment }
        : undefined,
  })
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
    ) {
      if (unsaved) void client.discard()
      props.back()
    }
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
    if (await props.signOut()) {
      await client.discard()
    } else {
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
    if (view.cacheError)
      return 'Local storage is unavailable. Keep this tab open until sync completes.'
    if (view.status === 'Offline') {
      if (!demo && 'evaluation' in identity)
        return 'Keep the evaluation tab open to sync on reconnect.'
      if (!view.cached) return 'Saving on this device…'
      if (
        !navigator.serviceWorker?.controller ||
        (navigator.onLine && !document.documentElement.dataset.offlineReady)
      )
        return 'Edits saved locally. Keep this tab open until the board reconnects.'
      return 'Saved on this device. Pending edits will sync on reconnect.'
    }

    if (view.waitingForCreation) return 'Waiting for the new object to sync…'
    if (!view.editable) return demo ? 'Local demo' : ''
    if (creation === 'retry') return 'Creation unconfirmed. Retry safely using the same request.'
    if (creation === 'denied') return 'The server declined this note.'
    if (view.restored) return 'Board restored. Personal undo history has reset.'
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
        {'back' in props && (
          <button className="plain" disabled={adding || signingOut} onClick={back}>
            ← Boards
          </button>
        )}
        <h1>
          {'title' in props
            ? props.title
            : !demo && 'evaluation' in identity
              ? 'Evaluation board'
              : 'Idea board'}
        </h1>
        <SyncStatus status={view.status} pending={view.pending} cached={view.cached ?? false} />
        {!demo && view.role && <span className="board-role">{view.role}</span>}
        {discussion?.toggle}
        {discussion && api && (
          <Notifications api={api} board={boardId} open={(item) => discussion.show(item)} />
        )}
        {api && !demo && !('evaluation' in identity) && view.role && connected && (
          <>
            <button
              className="plain"
              disabled={view.status === 'Saving'}
              onClick={() => setVersions(true)}
            >
              Versions
            </button>
            {versions && (
              <Versions
                role={view.role}
                board={identity.board}
                api={api}
                close={() => setVersions(false)}
              />
            )}
          </>
        )}
        {api && !demo && !('evaluation' in identity) && view.role === 'owner' && connected && (
          <button className="primary" onClick={() => setShare(true)}>
            Share
          </button>
        )}
        {!demo &&
          !('evaluation' in identity) &&
          api &&
          share &&
          view.role === 'owner' &&
          view.status !== 'Expired' && (
            <Share api={api} id={identity.board} close={() => setShare(false)} />
          )}
        <span className="identity">
          {demo
            ? identity
            : 'evaluation' in identity
              ? 'Evaluation'
              : 'offlineUser' in identity
                ? 'Offline'
                : identity.user.displayName}
        </span>
        {'leave' in props && (
          <button
            className="plain"
            onClick={() => {
              if (
                !unsaved ||
                window.confirm('Leaving will discard unsaved changes. Leave this board?')
              )
                props.leave()
            }}
          >
            Leave board
          </button>
        )}
        {'signOut' in props && (
          <button className="logout" disabled={signingOut || adding} onClick={logout}>
            Sign out
          </button>
        )}
      </div>
      <Canvas
        ai={
          discussion && api && view.role && !demo
            ? {
                api,
                board: boardId,
                role: view.role,
                userId: 'user' in identity ? identity.user.id : undefined,
                ready: view.status === 'Live' && !adding && !signingOut,
              }
            : undefined
        }
        client={client}
        canDraw={canAdd && creation !== 'retry'}
        create={add}
        retry={creation === 'retry'}
        canAdd={canAdd}
        onSticky={() => void add()}
        canUndo={view.canUndo && !adding && creation !== 'retry'}
        canRedo={view.canRedo && !adding && creation !== 'retry'}
        pickObject={discussion?.pick}
        notes={view.notes}
        editable={view.editable && !signingOut}
        view={viewport}
        setView={setViewport}
      >
        {discussion?.pins}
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
      {discussion?.panel}
      <div className="board-footer">
        {view.status === 'Expired' && (
          <span role="alert">
            Session ended. Copy any unsaved text, then sign out to log in again.
          </span>
        )}
        {view.status === 'Rejected' && !view.draft.length && (
          <span role="alert">Edit rejected. Copy unsaved text before reloading.</span>
        )}
        {!view.editable && view.status === 'Live' && (
          <span>{view.role === 'commenter' ? 'Can comment' : 'View only'}</span>
        )}
        {view.draft.length > 0 && (
          <details className="draft">
            <summary>Unsaved draft · kept out of the shared board</summary>
            <textarea
              aria-label="Unsaved draft"
              readOnly
              value={view.draft.map((n) => n.text).join('\n\n')}
            />
            <a
              download="unsaved-board-edits.json"
              href={
                'data:application/json;charset=utf-8,' +
                encodeURIComponent(JSON.stringify(view.draft, null, 2))
              }
            >
              Download draft with positions
            </a>
          </details>
        )}
        <span>{hint()}</span>
      </div>
    </div>
  )
}

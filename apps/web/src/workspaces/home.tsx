import { useEffect, useState } from 'react'
import { acceptInput, resourceId, type AccountSession, type BoardInfo } from '@mirro/shared'
import { BoardScreen } from '../board/board-screen.js'
import { Dashboard } from './dashboard.js'
import { message, workspaceApi } from './api.js'
import './style.css'

type Props = { session: AccountSession; signOut: () => Promise<boolean>; expired: () => void }

export function Home({ session, signOut, expired }: Props) {
  const [api] = useState(() => workspaceApi(session.token, expired))
  const [hash, setHash] = useState(location.hash)
  const [board, setBoard] = useState<BoardInfo>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const params = new URLSearchParams(hash.slice(1))
  const boardId = resourceId.safeParse(params.get('board')).data
  const invite = params.get('invite')
  function navigate(next: string) {
    history.replaceState(null, '', location.pathname + next)
    setError('')
    setHash(next)
  }
  function open(item: BoardInfo) {
    setBoard(item)
    navigate('#board=' + item.id)
  }
  useEffect(() => {
    function changed() {
      setBoard(undefined)
      setHash(location.hash)
      setError('')
    }
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])
  useEffect(() => {
    if (!boardId || board?.id === boardId) return
    let active = true
    api
      .board(boardId)
      .then((value) => {
        if (active) setBoard(value)
      })
      .catch((reason) => {
        if (active) setError(message(reason))
      })
    return () => {
      active = false
    }
  }, [api, boardId, board])
  async function accept() {
    const parsed = acceptInput.safeParse({ token: invite })
    if (!parsed.success) return setError('This link is invalid.')
    setBusy(true)
    try {
      open(await api.accept(parsed.data.token))
    } catch (reason) {
      setError(message(reason))
    } finally {
      setBusy(false)
    }
  }
  if (boardId && board?.id === boardId)
    return (
      <BoardScreen
        key={board.id}
        identity={{ ...session, board: board.id }}
        title={board.title}
        focusThread={resourceId.safeParse(params.get('thread')).data}
        focusComment={resourceId.safeParse(params.get('comment')).data}
        signOut={signOut}
        back={() => {
          setBoard(undefined)
          navigate('#workspace=' + board.workspaceId)
        }}
      />
    )
  if (invite !== null || boardId)
    return (
      <main className="landing">
        <div>
          <h1>{invite !== null ? 'Board invitation' : 'Opening board'}</h1>
          {invite !== null && (
            <>
              <p>Join this board as {session.user.email}?</p>
              <button className="primary" disabled={busy} onClick={accept}>
                Accept invitation
              </button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="plain" disabled={busy} onClick={() => navigate('')}>
            Back to workspaces
          </button>
        </div>
      </main>
    )
  return (
    <Dashboard
      api={api}
      user={session.user}
      selected={params.get('workspace')}
      choose={(id) => navigate('#workspace=' + id)}
      open={open}
      signOut={signOut}
    />
  )
}

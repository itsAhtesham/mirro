import { useEffect, useState, type FormEvent } from 'react'
import type { AccountSession, BoardInfo, Workspace } from '@mirro/shared'
import { MirroMark } from '@mirro/ui'
import { Notifications } from './notifications.js'
import { Dialog } from './dialog.js'
import { message, type WorkspaceApi } from './api.js'

type Props = {
  api: WorkspaceApi
  user: AccountSession['user']
  selected: string | null
  choose: (id: string) => void
  open: (board: BoardInfo) => void
  signOut: () => Promise<boolean>
}

export function Dashboard({ api, user, selected, choose, open, signOut }: Props) {
  const [spaces, setSpaces] = useState<Workspace[]>()
  const [creating, setCreating] = useState<'workspace' | 'board'>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [formError, setFormError] = useState('')
  const current = spaces?.find((item) => item.id === selected) ?? spaces?.[0]
  useEffect(() => {
    let active = true
    api
      .list()
      .then((items) => {
        if (active) setSpaces(items)
      })
      .catch((reason) => {
        if (active) setError(message(reason))
      })
    return () => {
      active = false
    }
  }, [api])
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name')).trim()
    if (!name) return setFormError('Enter a name.')
    setBusy(true)
    try {
      if (creating === 'workspace') {
        const item = await api.create(name)
        setSpaces((previous) => [...(previous ?? []), item])
        choose(item.id)
      } else if (current) open(await api.createBoard(current.id, name))
      setCreating(undefined)
      setFormError('')
    } catch (reason) {
      setFormError(message(reason))
    } finally {
      setBusy(false)
    }
  }
  async function logout() {
    setBusy(true)
    if (!(await signOut())) {
      setError('Could not confirm sign-out. Please try again.')
      setBusy(false)
    }
  }
  return (
    <div className="library">
      <div className="library-top">
        <div className="brand">
          <MirroMark />
          Mirro
        </div>
        <span>{user.displayName}</span>
        <Notifications
          api={api}
          open={(item) => {
            location.hash =
              'board=' + item.boardId + '&thread=' + item.threadId + '&comment=' + item.commentId
          }}
        />
        <button className="logout" disabled={busy} onClick={logout}>
          Sign out
        </button>
      </div>
      <aside>
        <h2>Workspaces</h2>
        <nav>
          {spaces?.map((item) => (
            <button
              key={item.id}
              aria-pressed={current?.id === item.id}
              onClick={() => choose(item.id)}
            >
              <b aria-hidden="true">{Array.from(item.name)[0]?.toUpperCase()}</b>
              <span>
                {item.name}
                {item.creatorId !== user.id && <small>Shared with you</small>}
              </span>
            </button>
          ))}
        </nav>
        <button className="plain" onClick={() => setCreating('workspace')}>
          ＋ New workspace
        </button>
      </aside>
      <div className="library-content">
        {error && <p role="alert">{error}</p>}
        {current ? (
          <>
            <div className="panel-heading">
              <div>
                <small>Workspace</small>
                <h1>{current.name}</h1>
              </div>
              {current.creatorId === user.id && (
                <button className="primary" onClick={() => setCreating('board')}>
                  ＋ New board
                </button>
              )}
            </div>
            <BoardList key={current.id} api={api} id={current.id} open={open} />
          </>
        ) : (
          !error && <p>{spaces ? 'Create your first workspace.' : 'Loading workspaces…'}</p>
        )}
      </div>
      {creating && (
        <Dialog
          title={'New ' + creating}
          close={() => {
            if (!busy) {
              setCreating(undefined)
              setFormError('')
            }
          }}
        >
          <form onSubmit={create}>
            <label>
              {creating === 'workspace' ? 'Workspace name' : 'Board title'}
              <input name="name" required maxLength={80} autoFocus />
            </label>
            {formError && <p role="alert">{formError}</p>}
            <button className="primary" disabled={busy}>
              Create {creating}
            </button>
          </form>
        </Dialog>
      )}
    </div>
  )
}

function BoardList({ api, id, open }: { api: WorkspaceApi; id: string; open: Props['open'] }) {
  const [boards, setBoards] = useState<BoardInfo[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api
      .boards(id)
      .then((items) => {
        if (active) setBoards(items)
      })
      .catch((reason) => {
        if (active) setError(message(reason))
      })
    return () => {
      active = false
    }
  }, [api, id])
  if (error) return <p role="alert">{error}</p>
  if (!boards) return <p>Loading boards…</p>
  return (
    <>
      <h2>
        Boards <span>{boards.length}</span>
      </h2>
      {!boards.length && <div className="no-boards">No boards here yet.</div>}
      <div className="board-grid">
        {boards.map((board) => (
          <button key={board.id} aria-label={'Open ' + board.title} onClick={() => open(board)}>
            <div className="cover" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <strong>{board.title}</strong>
            <small>{board.role}</small>
          </button>
        ))}
      </div>
    </>
  )
}

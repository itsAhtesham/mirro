import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import type { Discussion, Role } from '@mirro/shared'
import type { Note } from '@mirro/crdt'
import { useFeed } from '../workspaces/use-feed.js'
import { type WorkspaceApi } from '../workspaces/api.js'
import { type Camera } from './geometry.js'
import { CommentForm } from './comment-form.js'
import './discussion.css'

type Thread = Discussion['threads'][number]
type Location = { threadId: string; commentId?: string | undefined }
type Panel = Location | { kind: 'list' | 'choose' } | { objectId: string }
type Input = {
  api: WorkspaceApi | null
  board: string
  role: Role | null
  live: boolean
  notes: Note[]
  view: Camera
  focus: Location | undefined
  setView: Dispatch<SetStateAction<Camera>>
}

function label(note: Note) {
  return note.text.trim().slice(0, 72) || note.type
}

export function useDiscussion({ api, board, role, live, notes, view, focus, setView }: Input) {
  const [panel, setPanel] = useState<Panel | undefined>(focus)
  const [requested, setRequested] = useState<Location | undefined>(focus)
  const [refresh, reload] = useState(0)
  const load = useCallback(async () => api?.discussion(board), [api, board])
  const { data, error } = useFeed(api && live ? load : undefined, refresh)
  const byId = new Map<string, Note>()
  if (data?.threads.length || (panel && 'objectId' in panel))
    for (const note of notes) byId.set(note.id, note)
  const threads = data?.threads ?? []
  const active =
    panel && 'threadId' in panel ? threads.find((t) => t.threadId === panel.threadId) : undefined
  const objectId = active?.objectId ?? (panel && 'objectId' in panel ? panel.objectId : undefined)
  const selected = objectId ? byId.get(objectId) : undefined
  const highlightId = panel && 'threadId' in panel ? panel.commentId : undefined
  const found = !!data?.comments.some((row) => row.id === highlightId)
  const x = selected?.x ?? active?.x
  const y = selected?.y ?? active?.y
  // Focus a notification once, leaving subsequent pans and remote moves alone.
  useEffect(() => {
    if (
      live &&
      requested &&
      active?.threadId === requested.threadId &&
      x !== undefined &&
      y !== undefined
    ) {
      setView({ x: -x, y: -y, scale: 1 })
      setRequested(undefined)
    }
  }, [requested, active?.threadId, live, x, y, setView])
  useEffect(() => {
    if (!highlightId || !found) return
    document
      .querySelector('[data-comment="' + highlightId + '"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [highlightId, found])
  if (!api || !role || !live) return
  const service = api
  const canPost = role === 'owner' || role === 'editor' || role === 'commenter'
  const choose = panel && 'kind' in panel && panel.kind === 'choose' && canPost
  function show(value?: Panel) {
    setPanel(value)
    setRequested(value && 'threadId' in value ? value : undefined)
    if (value) reload((n) => n + 1)
  }
  function pick(id: string) {
    setPanel({ objectId: id })
  }
  const posts = data?.comments.filter((row) => row.threadId === active?.threadId) ?? []
  const first = new Map<string, string>()
  for (const post of data?.comments ?? [])
    if (!first.has(post.threadId)) first.set(post.threadId, post.body)
  const pins = new Map<string, Thread[]>()
  for (const thread of threads) {
    const current = pins.get(thread.objectId) ?? []
    current.push(thread)
    pins.set(thread.objectId, current)
  }
  const target = active
    ? { threadId: active.threadId }
    : selected
      ? { board, objectId: selected.id }
      : undefined
  return {
    show,
    pick: choose ? pick : undefined,
    toggle: (
      <button
        className="plain"
        aria-label="Comments"
        aria-expanded={!!panel}
        onClick={() => show(panel ? undefined : { kind: 'list' })}
      >
        Comments{threads.length ? ' · ' + threads.length : ''}
      </button>
    ),
    pins: [...pins].map(([id, rows]) => {
      const note = byId.get(id)
      const thread = rows.find((t) => t.threadId === active?.threadId) ?? rows[0]
      if (!note || !thread) return null
      return (
        <button
          key={id}
          className="discussion-pin"
          data-anchor={id}
          aria-label={'Open discussion on ' + label(note)}
          title={first.get(thread.threadId)}
          style={{
            left: 'calc(50% + ' + (view.x + (note.x + note.w / 2) * view.scale) + 'px)',
            top: 'calc(50% + ' + (view.y + (note.y - note.h / 2) * view.scale) + 'px)',
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          onClick={() => show({ threadId: thread.threadId })}
        >
          {rows.length}
        </button>
      )
    }),
    panel: panel && (
      <aside className="discussion-panel" aria-label="Comments">
        <header>
          <h2>Comments</h2>
          <button className="plain" aria-label="Close comments" onClick={() => show()}>
            ×
          </button>
        </header>
        {error && <p role="alert">{error}</p>}
        {!data && !error && <p role="status">Loading comments…</p>}
        {data && (
          <>
            {active || objectId ? (
              <>
                <button className="plain" onClick={() => show({ kind: 'list' })}>
                  ← All threads
                </button>
                <h3>{selected ? label(selected) : 'Object removed'}</h3>
                {!selected && <p>This discussion remains available at its original location.</p>}
                {active && (
                  <div className="thread-posts" aria-live="polite">
                    {posts.map((post) => (
                      <article
                        key={post.id}
                        data-comment={post.id}
                        data-highlight={post.id === highlightId}
                      >
                        <header>
                          <strong>{post.author}</strong>
                          <time dateTime={post.createdAt}>
                            {new Date(post.createdAt).toLocaleString()}
                          </time>
                        </header>
                        <div>
                          {post.mentions.map((name, i) => (
                            <span className="mention" key={i}>
                              @{name}{' '}
                            </span>
                          ))}
                          <span>{post.body}</span>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
                {target && canPost && (
                  <CommentForm
                    key={active?.threadId ?? objectId}
                    reply={!!active}
                    members={data.members}
                    post={async (input) => {
                      const saved = await service.comment(target, input)
                      show(saved)
                    }}
                  />
                )}
              </>
            ) : (
              <>
                {canPost && (
                  <button
                    className="primary"
                    aria-pressed={!!choose}
                    onClick={() => show({ kind: choose ? 'list' : 'choose' })}
                  >
                    {choose ? 'Cancel selection' : 'New thread'}
                  </button>
                )}
                {choose && (
                  <>
                    <p>Choose a shape or note on the board.</p>
                    <select
                      aria-label="Choose an object"
                      value=""
                      onChange={(event) => pick(event.target.value)}
                    >
                      <option disabled value="">
                        Choose an object
                      </option>
                      {notes.map((note) => (
                        <option key={note.id} value={note.id}>
                          {label(note)}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                {!threads.length && !choose && <p>No comments on this board yet.</p>}
                {panel && 'threadId' in panel && !active && (
                  <p role="status">This thread is unavailable.</p>
                )}
                <div className="thread-index">
                  {threads.map((thread) => {
                    const note = byId.get(thread.objectId)
                    return (
                      <button
                        key={thread.threadId}
                        onClick={() => show({ threadId: thread.threadId })}
                      >
                        <small>{note ? note.type : 'Object removed'}</small>
                        <strong>{first.get(thread.threadId)}</strong>
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </>
        )}
        {role === 'viewer' && <small>Read-only access</small>}
      </aside>
    ),
  }
}

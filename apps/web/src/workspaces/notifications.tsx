import { useState } from 'react'
import type { InboxItem } from '@mirro/shared'
import { message, type WorkspaceApi } from './api.js'
import { useFeed } from './use-feed.js'
import { Dialog } from './dialog.js'

export function Notifications({
  api,
  board,
  open,
}: {
  api: WorkspaceApi
  board?: string
  open: (item: InboxItem) => void
}) {
  const [visible, setVisible] = useState(false)
  const { data, error } = useFeed(api.inbox, visible)
  const items = data?.filter((item) => !board || item.boardId === board) ?? []
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  async function follow(item: InboxItem) {
    setBusy(true)
    try {
      await api.readMention(item.commentId)
      open(item)
      setVisible(false)
    } catch (reason) {
      setFailure(message(reason))
    } finally {
      setBusy(false)
    }
  }
  const unread = items.filter((item) => !item.read).length
  return (
    <>
      <button
        aria-label="Notifications"
        className="plain inbox-button"
        onClick={() => {
          setFailure('')
          setVisible(true)
        }}
      >
        Notifications{unread > 0 && <b>{unread}</b>}
      </button>
      {visible && (
        <Dialog title="Notifications" close={() => setVisible(false)}>
          {(failure || error) && <p role="alert">{failure || error}</p>}
          {data && !error && !items.length && <p>No mentions yet.</p>}
          <div className="inbox-items">
            {items.map((item) => (
              <button
                key={item.commentId}
                disabled={busy}
                data-unread={!item.read}
                onClick={() => void follow(item)}
              >
                <strong>
                  {!item.read && <span aria-label="Unread">● </span>}
                  {item.author} mentioned you
                </strong>
                <span>{item.body}</span>
                <small>
                  {item.title} · {new Date(item.createdAt).toLocaleString()}
                </small>
              </button>
            ))}
          </div>
        </Dialog>
      )}
    </>
  )
}

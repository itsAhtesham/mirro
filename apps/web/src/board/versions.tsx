import { useEffect, useState } from 'react'
import { type VersionSummary, type Note } from '@mirro/crdt'
import { type Role, canEdit } from '@mirro/shared'
import { message, type WorkspaceApi } from '../workspaces/api.js'
import { Dialog } from '../workspaces/dialog.js'

type Props = { api: WorkspaceApi; board: string; role: Role; close: () => void }
export function Versions({ api, board, role, close }: Props) {
  const [rows, setRows] = useState<VersionSummary[]>([])
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<{ version: VersionSummary; notes: Note[] }>()
  useEffect(() => {
    let active = true
    api
      .versions(board)
      .then((items) => {
        if (active) setRows(items)
      })
      .catch((reason) => {
        if (active) setError(message(reason))
      })
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
    }
  }, [api, board])
  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (reason) {
      setError(message(reason))
    } finally {
      setBusy(false)
    }
  }
  async function save() {
    await api.save(board, label)
    setLabel('')
    setRows(await api.versions(board))
  }
  async function restore(version: VersionSummary) {
    if (
      !window.confirm(
        'Restore “' +
          version.label +
          '”? The current canvas will be saved as a backup and everyone will reconnect.',
      )
    )
      return
    await api.restore(board, version.id)
    close()
  }
  return (
    <Dialog title="Versions" close={close}>
      {canEdit(role) && (
        <form
          className="version-save"
          onSubmit={(event) => {
            event.preventDefault()
            void run(save)
          }}
        >
          <label>
            Version name
            <input
              required
              maxLength={80}
              placeholder="Design review"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          </label>
          <button className="primary" disabled={busy || !label.trim()}>
            Save version
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {!busy && !rows.length && !error && <p>No versions saved yet.</p>}
      <div className="version-list">
        {rows.map((version) => (
          <button
            className="plain"
            key={version.id}
            disabled={busy}
            aria-pressed={preview?.version.id === version.id}
            onClick={() =>
              void run(async () =>
                setPreview({ version, notes: await api.preview(board, version.id) }),
              )
            }
          >
            <strong>{version.label}</strong>
            <small>{new Date(version.createdAt).toLocaleString()}</small>
          </button>
        ))}
      </div>
      {preview && (
        <section className="version-preview">
          <h3>Preview · {preview.notes.length} objects</h3>
          <ul>
            {preview.notes.map((note) => (
              <li key={note.id}>
                <small>
                  {note.type} · ({note.x}, {note.y}) · {note.w} × {note.h}
                </small>
                <div>{note.text}</div>
              </li>
            ))}
          </ul>
          {role === 'owner' && (
            <button
              className="primary"
              disabled={busy}
              onClick={() => void run(() => restore(preview.version))}
            >
              Restore version
            </button>
          )}
        </section>
      )}
    </Dialog>
  )
}

import { useEffect, useState } from 'react'
import { linkInput, role, type BoardAccess } from '@mirro/shared'
import { Dialog } from './dialog.js'
import { message, type WorkspaceApi } from './api.js'

export function Share({ id, api, close }: { id: string; api: WorkspaceApi; close: () => void }) {
  const [access, setAccess] = useState<BoardAccess>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState<{ url: string; id: string }>()
  const [copied, setCopied] = useState(false)
  const [grant, setGrant] = useState('viewer')
  useEffect(() => {
    let active = true
    api
      .access(id)
      .then((result) => {
        if (active) setAccess(result)
      })
      .catch((reason) => {
        if (active) setError(message(reason))
      })
    return () => {
      active = false
    }
  }, [api, id])
  async function update(work?: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await work?.()
      const latest = await api.access(id)
      setAccess(latest)
      setLink((previous) =>
        latest.links.some((item) => item.id === previous?.id) ? previous : undefined,
      )
    } catch (reason) {
      setError(message(reason))
    } finally {
      setBusy(false)
    }
  }
  async function issue() {
    const invitation = await api.issue(id, grant)
    setLink({ id: invitation.id, url: location.origin + '/#invite=' + invitation.token })
    setCopied(false)
  }
  async function copy() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link.url)
      setCopied(true)
    } catch {
      setError('Select the link and copy it manually.')
    }
  }
  return (
    <Dialog title="Share board" close={close}>
      <p>Create a single-use invitation. It expires in seven days.</p>
      <div className="share-row">
        <select
          aria-label="Invitation role"
          value={grant}
          onChange={(e) => setGrant(e.target.value)}
        >
          {linkInput.shape.role.options.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <button className="primary" disabled={busy || !access} onClick={() => void update(issue)}>
          Create link
        </button>
      </div>
      {link && (
        <div className="share-row">
          <input
            aria-label="Invitation link"
            readOnly
            value={link.url}
            onFocus={(e) => e.target.select()}
          />
          <button className="plain" onClick={copy}>
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {access && (
        <>
          {access.links.length > 0 && <h3>Pending invitations</h3>}
          {access.links.map((item) => (
            <div className="share-row" key={item.id}>
              <span>
                {item.role} · {item.id.slice(0, 6)}{' '}
                <small>Expires {new Date(item.expiresAt).toLocaleDateString()}</small>
              </span>
              <button
                className="plain"
                disabled={busy}
                onClick={() => void update(() => api.revoke(id, item.id))}
              >
                Revoke
              </button>
            </div>
          ))}
          <div className="panel-heading">
            <h3>People with access</h3>
            <button className="plain refresh" disabled={busy} onClick={() => void update()}>
              Refresh
            </button>
          </div>
          {access.members.map((member) => (
            <div className="share-row" key={member.id}>
              <span>
                {member.displayName}
                <small>{member.email}</small>
              </span>
              <select
                aria-label={'Role for ' + member.email}
                disabled={busy}
                value={member.role}
                onChange={(event) => {
                  const next = event.target.value
                  if (
                    next === 'owner' &&
                    !window.confirm('Allow ' + member.email + ' to manage access to this board?')
                  )
                    return
                  void update(() => api.setRole(id, member.id, next))
                }}
              >
                {role.options.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </div>
          ))}
        </>
      )}
    </Dialog>
  )
}

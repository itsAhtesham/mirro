import { useEffect, useState, type FormEvent } from 'react'
import { minimumPasswordLength, maximumPasswordLength, type AccountSession } from '@mirro/shared'
import { MirroMark } from '@mirro/ui'
import { BoardScreen } from '../board/board-screen.js'
import { offlineIdentity, forgetBoards } from '../board/offline.js'
import { Home } from '../workspaces/home.js'
import { restore, signIn, signOut } from './api.js'
import './style.css'

export function Accounts() {
  const [session, setSession] = useState<AccountSession>()
  const [register, setRegister] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const [checking, setChecking] = useState(true)
  useEffect(() => {
    let active = true
    restore()
      .then((saved) => {
        if (active) {
          if (!saved) forgetBoards()
          setSession(saved)
        }
      })
      .catch(() => {
        if (active) setError('Could not check your session. Please try signing in.')
      })
      .finally(() => {
        if (active) setChecking(false)
      })
    return () => {
      active = false
    }
  }, [])
  function clearSession() {
    forgetBoards()
    history.replaceState(null, '', location.pathname)
    setSession(undefined)
    setRegister(false)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const result = await signIn(new FormData(event.currentTarget), register)
    if (typeof result === 'string') setError(result)
    else setSession(result)
    setBusy(false)
  }
  async function logout() {
    if (!session || !(await signOut(session.token))) return false
    clearSession()
    return true
  }
  const submitLabel = register ? 'Create account' : 'Sign in'
  if (checking) return <main>Opening Mirro…</main>
  if (!session && error && !navigator.onLine) {
    const identity = offlineIdentity()
    if (identity) return <BoardScreen identity={identity} />
  }
  if (session) return <Home session={session} signOut={logout} expired={clearSession} />

  return (
    <main className="accounts">
      <div className="account-card">
        <div className="account-art" aria-hidden="true">
          <div className="brand">
            <MirroMark />
            Mirro
          </div>
          <div className="paper idea">
            A rough
            <br />
            idea
          </div>
          <svg
            viewBox="0 0 112 90"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 4C2 74 99 19 59 12C24 6 39 87 106 75M92 62L106 75L92 86" />
          </svg>
          <div className="paper plan">
            A clear
            <br />
            plan
          </div>
        </div>
        <form onSubmit={submit} key={String(register)}>
          <div className="brand">
            <MirroMark />
            Mirro
          </div>
          <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
          <p>
            {location.hash.startsWith('#invite=')
              ? 'Sign in or create an account to accept your board invitation.'
              : 'Open your workspaces and shared boards.'}
          </p>
          {register && (
            <label>
              Display name
              <input required autoComplete="name" name="displayName" maxLength={64} />
            </label>
          )}
          <label>
            Email
            <input required autoComplete="email" name="email" type="email" maxLength={254} />
          </label>
          <label>
            Password
            <input
              required
              autoComplete={register ? 'new-password' : 'current-password'}
              name="password"
              type="password"
              aria-describedby={register ? 'password-help' : undefined}
            />
          </label>
          {register && (
            <small id="password-help">
              Use {minimumPasswordLength}–{maximumPasswordLength} characters. Spaces are welcome.
            </small>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="submit" disabled={busy}>
            {busy ? 'Please wait…' : submitLabel}
          </button>
          <div className="switch">
            {register ? 'Already registered?' : 'New to Mirro?'}{' '}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setError('')
                setRegister(!register)
              }}
            >
              {register ? 'Sign in' : 'Create account'}
            </button>
          </div>
        </form>
      </div>
    </main>
  )
}

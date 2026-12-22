import { useState, type FormEvent } from 'react'
import { minimumPasswordLength, maximumPasswordLength, type AccountSession } from '@mirro/shared'
import { MirroMark } from '@mirro/ui'
import { BoardScreen } from '../board/board-screen.js'
import { signIn, signOut } from './api.js'
import './style.css'

export function Accounts() {
  const [session, setSession] = useState<AccountSession>()
  const [register, setRegister] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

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
    setSession(undefined)
    setRegister(false)
    return true
  }
  const submitLabel = register ? 'Create account' : 'Sign in'
  if (session) return <BoardScreen identity={session} signOut={logout} />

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
            {register ? 'Start with a private whiteboard.' : 'Sign in to open your whiteboard.'}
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

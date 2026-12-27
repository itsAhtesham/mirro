import { prepareShell } from './board/offline.js'
import { Evaluation } from './board/evaluation.js'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { demoRole } from '@mirro/shared'
import { App } from './app.js'
import { Accounts } from './auth/accounts.js'
import { BoardScreen } from './board/board-screen.js'
import './style.css'

if (import.meta.env.VITE_ACCOUNTS || import.meta.env.VITE_BOARD_DEMO) {
  void prepareShell()
    .then((ready) => {
      if (ready) document.documentElement.dataset.offlineReady = 'true'
    })
    .catch(() => {})
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing React root')

function Entry() {
  if (
    import.meta.env.VITE_ACCOUNTS &&
    import.meta.env.VITE_EVALUATION &&
    location.hash.startsWith('#eval/')
  ) {
    return <Evaluation board={location.hash.slice(6)} />
  }
  if (import.meta.env.VITE_ACCOUNTS) return <Accounts />
  if (import.meta.env.VITE_BOARD_DEMO) {
    const identity = demoRole
      .catch('viewer')
      .parse(new URLSearchParams(location.search).get('role') ?? 'owner')
    return <BoardScreen identity={identity} />
  }
  return <App />
}

createRoot(root).render(
  <StrictMode>
    <Entry />
  </StrictMode>,
)

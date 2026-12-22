import { DemoBoard } from './board/demo-board.js'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app.js'
import './style.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing application root')

createRoot(root).render(
  <StrictMode>{import.meta.env.VITE_BOARD_DEMO ? <DemoBoard /> : <App />}</StrictMode>,
)

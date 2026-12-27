import { useCallback, useState } from 'react'
import { type AIJob, type AIRequest, type Role, canEdit } from '@mirro/shared'
import { type WorkspaceApi, message } from '../workspaces/api.js'
import { useFeed } from '../workspaces/use-feed.js'
import './ai.css'

export type AssistantAccess = {
  api: WorkspaceApi
  board: string
  role: Role
  userId: string | undefined
  ready: boolean
}
type Props = AssistantAccess & { stickies: string[]; focus: (ids: string[]) => void }
const names = { cluster: 'Group stickies', diagram: 'Draw diagram', summary: 'Summarize board' }
const stages = {
  queued: 'Queued',
  reading: 'Reading input',
  generating: 'Generating',
  validating: 'Checking result',
  applying: 'Applying to the board',
  completed: 'Completed',
  cancelled: 'Cancelled',
  failed: 'Failed',
  stale: 'Needs regeneration',
}
const problems: Record<string, string> = {
  UNAUTHORIZED: 'The requesting session ended. Run the action again after signing in.',
  BOARD_EDIT_DENIED: 'The requester can no longer edit this board.',
  WORKER_INTERRUPTED: 'The worker stopped during generation. Retry the request.',
  NO_CREDENTIAL: 'Set the provider and key on the worker and restart it.',
  INVALID_OUTPUT: 'The model returned an invalid result. Try again.',
  RATE_LIMITED: 'Groq rate limit reached. Wait a minute before retrying.',
  PROVIDER_AUTH: 'The provider declined the worker credentials.',
  PROVIDER_TIMEOUT: 'The provider timed out.',
  INPUT_CHANGED: 'The source notes changed. Run the action again with current inputs.',
  BOARD_RESTORED: 'The board was restored. Run the action again.',
  LAYOUT_LIMIT: 'The output would exceed board limits. Use fewer or smaller objects.',
  ACCESS_CHANGED: 'The original editor lost access. Ask a current editor to run this.',
  SUMMARY_TOO_LARGE: 'The summary is too large. Shorten the source material.',
}
export function Facilitator({ api, board, role, userId, ready, stickies, focus }: Props) {
  const [open, setOpen] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, reload] = useState(0)
  const [retry, setRetry] = useState<AIRequest>()
  const fetchJobs = useCallback(() => api.aiJobs(board), [api, board])
  const { data: rows, error: unavailable } = useFeed(fetchJobs, version, open ? 900 : 6000)
  const editable = canEdit(role)
  const active =
    rows?.filter((row) => !['completed', 'cancelled', 'failed', 'stale'].includes(row.status))
      .length ?? 0
  const locked = busy || !ready
  async function run(action: () => Promise<AIJob>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      setRetry(undefined)
    } catch (reason) {
      setError(message(reason))
    } finally {
      setBusy(false)
      reload((value) => value + 1)
    }
  }
  function start(request: AIRequest) {
    setRetry(request)
    void run(() => api.aiStart(board, request))
  }
  return (
    <div className="facilitator">
      <button
        className="ai-toggle"
        aria-expanded={open}
        aria-label="AI facilitator"
        onClick={() => setOpen(!open)}
      >
        ✦ AI facilitator {active > 0 && <span>{active} active</span>}
      </button>
      {open && (
        <aside className="ai-panel" aria-label="AI facilitator">
          <div className="ai-heading">
            <h2>AI facilitator</h2>
            <button className="plain" aria-label="Close AI" onClick={() => setOpen(false)}>
              ×
            </button>
          </div>
          {editable && (
            <>
              <p>
                Groq receives the selected text, diagram prompt or board text for the action you
                choose.
              </p>
              <button
                className="plain"
                disabled={locked || stickies.length < 2 || stickies.length > 32}
                onClick={() => start({ kind: 'cluster', id: crypto.randomUUID(), ids: stickies })}
              >
                Group stickies ({stickies.length})
              </button>
              <small>Shift-click or box-select 2–32 sticky notes.</small>
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  if (prompt.trim()) start({ kind: 'diagram', id: crypto.randomUUID(), prompt })
                }}
              >
                <label>
                  Architecture prompt
                  <textarea
                    placeholder="Draw the architecture of a URL shortener"
                    maxLength={1200}
                    rows={3}
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value)}
                  />
                </label>
                <button className="primary" disabled={locked || !prompt.trim()}>
                  Draw diagram
                </button>
              </form>
              <button
                className="plain"
                disabled={locked}
                onClick={() => start({ kind: 'summary', id: crypto.randomUUID() })}
              >
                Summarize board
              </button>
              <small>Includes decisions and action items.</small>
            </>
          )}
          {(error || unavailable) && <p role="alert">{error || unavailable}</p>}
          {error && retry && (
            <button className="plain" disabled={locked} onClick={() => start(retry)}>
              Retry submission
            </button>
          )}
          <h3>Shared actions</h3>
          <div aria-live="polite">
            {rows?.length === 0 && <p>No AI actions yet.</p>}
            {rows?.map((job) => {
              const own = userId === job.requesterId || !userId
              const undo = job.current && job.status === 'completed' && !job.reversed
              const retryable = job.current && job.status === 'failed'
              const working =
                job.current && !['completed', 'cancelled', 'failed', 'stale'].includes(job.status)
              return (
                <article key={job.id} data-ai-job={job.id} data-stage={job.status}>
                  <strong>{names[job.kind]}</strong>
                  <small>
                    {new Date(job.createdAt).toLocaleTimeString()} ·{' '}
                    {!job.current
                      ? 'Previous version'
                      : job.reversed
                        ? 'Undone'
                        : stages[job.status]}
                  </small>
                  {job.error && (
                    <p>
                      {problems[job.error] ??
                        'This request could not finish. Check the board and try again.'}
                    </p>
                  )}
                  {undo && (
                    <button
                      className="plain"
                      onClick={() => {
                        focus(job.affected)
                        setOpen(false)
                      }}
                    >
                      Show result
                    </button>
                  )}
                  {undo && editable && (
                    <button
                      className="plain"
                      disabled={locked}
                      onClick={() => void run(() => api.aiChange(board, job.id, 'undo'))}
                    >
                      Undo AI action
                    </button>
                  )}
                  {editable && own && (working || retryable) && (
                    <button
                      className="plain"
                      disabled={locked}
                      onClick={() =>
                        void run(() => api.aiChange(board, job.id, retryable ? 'retry' : 'cancel'))
                      }
                    >
                      {retryable ? 'Retry' : 'Cancel'}
                    </button>
                  )}
                </article>
              )
            })}
          </div>
        </aside>
      )}
    </div>
  )
}

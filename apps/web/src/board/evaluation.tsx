import { useState } from 'react'
import { evalToken, resourceId } from '@mirro/shared'
import { BoardScreen } from './board-screen.js'

// The board UUID can be shared. Keep the bearer token in memory for this tab.
export function Evaluation({ board }: { board: string }) {
  const [token, setToken] = useState('')
  const [error, setError] = useState(false)
  const id = resourceId.safeParse(board)
  if (!id.success) return <main>Invalid board ID</main>
  if (token)
    return (
      <BoardScreen
        leave={() => setToken('')}
        identity={{ evaluation: true, board: id.data, token }}
      />
    )
  return (
    <main>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const input = evalToken.safeParse(new FormData(event.currentTarget).get('token'))
          if (input.success) setToken(input.data)
          else setError(true)
        }}
      >
        <h1>Join evaluation board</h1>
        <label>
          Board token <input type="password" name="token" autoComplete="off" required />
        </label>
        <button className="primary">Join board</button>
        {error && <p role="alert">Check the evaluation token.</p>}
      </form>
    </main>
  )
}

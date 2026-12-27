import { Client } from 'pg'

// LISTEN first, then scan committed rows. A notification can be coalesced or
// lost during disconnect, so the database always decides what still needs work.
// Each pass returns milliseconds to its next deadline or undefined when idle.
export function watchAI(
  url: string,
  channel: 'ai_generate' | 'ai_apply',
  drain: () => Promise<number | undefined>,
) {
  let stopped = false
  let pending = false
  let wake: (() => void) | undefined
  function signal() {
    pending = true
    wake?.()
  }
  function wait(ms?: number) {
    return new Promise<void>((resolve) => {
      const timer =
        ms === undefined ? undefined : setTimeout(finish, Math.min(2147483647, Math.max(1, ms)))
      function finish() {
        clearTimeout(timer)
        wake = undefined
        resolve()
      }
      wake = finish
    })
  }
  async function run() {
    while (!stopped) {
      const listener = new Client({
        application_name: channel,
        connectionString: url,
        connectionTimeoutMillis: 5000,
        keepAlive: true,
      })
      let lost = false
      function disconnected() {
        lost = true
        signal()
      }
      listener.on('error', disconnected)
      listener.on('end', disconnected)
      listener.on('notification', signal)
      try {
        await listener.connect()
        await listener.query(channel === 'ai_generate' ? 'LISTEN ai_generate' : 'LISTEN ai_apply')
        while (!stopped && !lost) {
          pending = false
          const delay = await drain()
          if (!pending && !stopped && !lost && delay !== 0) await wait(delay)
        }
      } catch {
        if (!stopped) console.warn('AI queue connection interrupted', channel)
      } finally {
        await listener.end().catch(() => {})
      }
      if (!stopped) await wait(3000)
    }
  }
  const done = run()
  return async () => {
    stopped = true
    signal()
    await done
  }
}

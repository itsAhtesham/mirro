import { useEffect, useState } from 'react'
import { message } from './api.js'

// Load immediately after a local action, then check for other users' posts.
// Wait for each response before scheduling another request.
export function useFeed<T>(
  load: (() => Promise<T>) | undefined,
  revision: number | boolean,
  interval = 5000,
) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (!load) return
    let active = true
    let timer: number
    async function refresh(read: () => Promise<T>) {
      try {
        const next = await read()
        if (active) {
          setData(next)
          setError('')
        }
      } catch (reason) {
        if (active) {
          setData(undefined)
          setError(message(reason))
        }
      } finally {
        if (active) timer = window.setTimeout(() => void refresh(read), interval)
      }
    }
    void refresh(load)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [load, revision, interval])
  return { data, error }
}

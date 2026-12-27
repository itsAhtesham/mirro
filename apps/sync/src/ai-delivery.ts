import { readyAIJobs, type Database } from '@mirro/database'
import type { writerRegistry } from './access.js'

// A completed model call survives a sync restart. Any writer can discover it,
// but only the fenced board transaction can consume its applying state.
export function startDelivery(db: Database, find: ReturnType<typeof writerRegistry>) {
  let running: Promise<void> | undefined
  async function deliver() {
    for (const job of await readyAIJobs(db)) {
      try {
        await (await find(job.boardId)).applyAI(job.id)
      } catch {
        console.warn('AI apply deferred', job.id)
      }
    }
  }
  const timer = setInterval(() => {
    if (running) return
    running = deliver()
      .catch(() => {
        console.warn('AI delivery waiting for storage')
      })
      .finally(() => {
        running = undefined
      })
  }, 450)
  return async () => {
    clearInterval(timer)
    await running
  }
}

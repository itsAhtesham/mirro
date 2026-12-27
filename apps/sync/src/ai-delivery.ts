import { readyAIJobs, watchAI, type Database } from '@mirro/database'
import type { writerRegistry } from './access.js'

// A completed model call survives a sync restart. Any writer can discover it,
// but only the fenced board transaction can consume its applying state.
export function startDelivery(db: Database, url: string, find: ReturnType<typeof writerRegistry>) {
  return watchAI(url, 'ai_apply', async () => {
    const rows = await readyAIJobs(db)
    for (const job of rows) {
      try {
        await (await find(job.boardId)).applyAI(job.id)
      } catch {
        console.warn('AI apply deferred', job.id)
      }
    }
    // Drain a backlog immediately. Back off if a concurrent revision deferred an edit.
    if (!rows.length) return
    const remaining = await readyAIJobs(db)
    if (!remaining.length) return
    return remaining.some((item) => rows.some((row) => row.id === item.id)) ? 2000 : 0
  })
}

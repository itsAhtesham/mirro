import { canEdit, jobData, validateOutput, type Result } from '@mirro/shared'
import {
  claimAI,
  progressAI,
  nextAIJob,
  watchAI,
  resolveSession,
  readRole,
  type Database,
} from '@mirro/database'
import { generate } from './generate.js'
import { type Generate, ProviderFailure } from './groq.js'

export async function processJob(db: Database, id: string, call: Generate) {
  const job = await claimAI(db, id)
  if (!job) return
  try {
    if (job.attempts > 3) return progressAI(db, job, 'failed', { error: 'WORKER_INTERRUPTED' })
    const data = jobData.parse(job.input)
    const role = await readRole(db, job.boardId, job.requesterId)
    const session = await resolveSession(db, job.sessionDigest)
    const board = await db.query.boards.findFirst({
      columns: { generation: true },
      where: (t, { eq }) => eq(t.id, job.boardId),
    })
    if (session?.userId !== job.requesterId || !role || !canEdit(role))
      return progressAI(db, job, 'failed', { error: 'ACCESS_CHANGED' })
    if (board?.generation !== job.generation)
      return progressAI(db, job, 'stale', { error: 'BOARD_RESTORED' })
    const raw = await generate(data, async (kind, content) => {
      // A long map/reduce can span several provider calls. Renew the SQL lease
      // and stop sending chunks as soon as the requester cancels.
      if (!(await progressAI(db, job, 'generating'))) throw new ProviderFailure('CANCELLED')
      return call(kind, content)
    })
    if (!(await progressAI(db, job, 'validating'))) return
    let output: Result
    try {
      output = validateOutput(data.request.kind, raw, data.sources)
    } catch {
      throw new ProviderFailure('INVALID_OUTPUT')
    }
    await progressAI(db, job, 'applying', { output })
  } catch (error) {
    const code = error instanceof ProviderFailure ? error.code : 'INVALID_OUTPUT'
    // Strict JSON cannot enforce references between generated nodes. Requeue once
    // so a fresh claim checks access, cancellation and generation before another call.
    const retryDiagram =
      error instanceof ProviderFailure &&
      code === 'INVALID_OUTPUT' &&
      job.kind === 'diagram' &&
      job.attempts === 1
    if (retryDiagram || (error instanceof ProviderFailure && error.temporary && job.attempts < 3)) {
      await progressAI(db, job, 'queued', {
        ...(!retryDiagram && { error: code }),
        delay: code === 'RATE_LIMITED' ? 60000 : 1000 * 2 ** job.attempts,
      })
    } else await progressAI(db, job, 'failed', { error: code })
  }
}
export function startJobs(db: Database, url: string, call: Generate) {
  return watchAI(url, 'ai_generate', async () => {
    // One generation at a time. The conditional SQL claim fences duplicate deliveries.
    const job = await nextAIJob(db)
    if (!job) return
    if (job.waitMs > 0) return job.waitMs
    await processJob(db, job.id, call)
    return 0
  })
}

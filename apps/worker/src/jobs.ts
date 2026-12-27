import { Queue, Worker } from 'bullmq'
import { canEdit, jobData, resourceId, validateOutput } from '@mirro/shared'
import {
  claimAI,
  progressAI,
  dueAIJobs,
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
    const output = validateOutput(data.request.kind, raw, data.sources)
    await progressAI(db, job, 'applying', { output })
  } catch (error) {
    const code = error instanceof ProviderFailure ? error.code : 'INVALID_OUTPUT'
    if (error instanceof ProviderFailure && error.temporary && job.attempts < 3) {
      await progressAI(db, job, 'queued', {
        error: code,
        delay: code === 'RATE_LIMITED' ? 60000 : 1000 * 2 ** job.attempts,
      })
    } else await progressAI(db, job, 'failed', { error: code })
  }
}
export function startJobs(
  db: Database,
  connection: {
    host: string
    port: number
    password?: string
    username?: string
    db?: number
    tls?: Record<string, never>
  },
  call: Generate,
) {
  const name = 'board-ai'
  const queue = new Queue(name, { connection })
  const worker = new Worker<unknown>(
    name,
    async (task) => {
      const id = resourceId.parse(task.data)
      await processJob(db, id, call)
    },
    { connection, concurrency: 1 },
  )
  worker.on('failed', () => console.warn('AI job delivery will be retried'))
  worker.on('error', () => console.warn('AI queue consumer unavailable'))
  queue.on('error', () => console.warn('AI delivery waiting for Redis'))
  // Reconcile the durable outbox even if the process died between the SQL commit
  // and enqueue or Redis lost the job. PostgreSQL grants one expiring lease per job.
  async function dispatch() {
    const jobs = await dueAIJobs(db)
    for (const { id } of jobs) {
      await queue.add('generate', id, { jobId: id, removeOnComplete: true, removeOnFail: true })
    }
  }
  let sending: Promise<void> | undefined
  const timer = setInterval(() => {
    if (sending) return
    sending = dispatch()
      .catch(() => console.warn('AI enqueue deferred'))
      .finally(() => {
        sending = undefined
      })
  }, 500)
  return async () => {
    clearInterval(timer)
    await sending
    await Promise.all([worker.close(), queue.close()])
  }
}

export function redisSettings(env: NodeJS.ProcessEnv) {
  const url = new URL(env.REDIS_URL || 'redis://127.0.0.1:' + (env.REDIS_HOST_PORT || '56379'))
  if (!['redis:', 'rediss:'].includes(url.protocol) || !/^\/\d*$/.test(url.pathname || '/'))
    throw new Error('Invalid Redis settings')
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    db: Number(url.pathname.slice(1) || 0),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
  }
}

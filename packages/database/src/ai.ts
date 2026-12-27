import { randomUUID } from 'node:crypto'
import { and, count, desc, eq, inArray, lte, sql } from 'drizzle-orm'
import { aiJob, jobData, type JobData, type AIStage, type Result } from '@mirro/shared'
import { type Database } from './client.js'
import { aiJobs, aiActions, boards, boardMembers } from './schema.js'
import { StorageError } from './errors.js'
import { lockSession } from './sessions.js'
import { readRole } from './replay.js'

type Revision = Pick<typeof boards.$inferSelect, 'generation' | 'head' | 'writerFence'>
type Actor = { userId: string; sessionDigest: string }
const active = ['queued', 'reading', 'generating', 'validating', 'applying']
const pending = inArray(aiJobs.status, active.slice(0, -1))
const due = and(pending, lte(aiJobs.availableAt, sql`now()`))
const table = aiJobs

// Only public progress fields leave storage. Source text, digests and model
// output are never returned to the browser in job responses.
function visible(db: Database, userId: string) {
  return db
    .select({
      id: table.id,
      boardId: table.boardId,
      kind: table.kind,
      status: table.status,
      requesterId: table.requesterId,
      current: sql<boolean>`${boards.generation}=${table.generation}`,
      generation: table.generation,
      createdAt: table.createdAt,
      attempts: table.attempts,
      error: table.error,
      reversed: sql<boolean>`${aiActions.reversedAt} is not null`,
      affected: sql<unknown>`coalesce((select json_agg(row->>'id') from jsonb_array_elements(${aiActions.after}) row),'[]'::json)`,
    })
    .from(table)
    .innerJoin(boards, eq(boards.id, table.boardId))
    .innerJoin(
      boardMembers,
      and(eq(boardMembers.boardId, table.boardId), eq(boardMembers.userId, userId)),
    )
    .leftJoin(aiActions, eq(table.id, aiActions.id))
}
function publicJob(row: unknown) {
  if (!row || typeof row !== 'object' || !('createdAt' in row) || !(row.createdAt instanceof Date))
    throw new StorageError('AI_UNAVAILABLE')
  return aiJob.parse({ ...row, createdAt: row.createdAt.toISOString() })
}
export async function getAIJob(db: Database, userId: string, id: string) {
  const [row] = await visible(db, userId).where(eq(table.id, id))
  return publicJob(row)
}
export async function listAIJobs(db: Database, boardId: string, userId: string) {
  if (!(await readRole(db, boardId, userId))) throw new StorageError('BOARD_EDIT_DENIED')
  const rows = await visible(db, userId)
    .where(eq(table.boardId, boardId))
    .orderBy(desc(table.createdAt))
    .limit(50)
  return rows.map(publicJob)
}
async function checkCapacity(tx: Database, boardId: string) {
  const [busy] = await tx
    .select({ n: count() })
    .from(table)
    .where(and(eq(table.boardId, boardId), inArray(table.status, active)))
  if (busy && busy.n >= 4) throw new StorageError('AI_LIMIT')
}
export function enqueueAI(
  db: Database,
  boardId: string,
  actor: Actor,
  revision: Revision,
  data: JobData,
) {
  return db.transaction(async (tx) => {
    const [board] = await tx.select().from(boards).where(eq(boards.id, boardId)).for('update')
    await lockSession(tx, actor.sessionDigest, actor.userId)
    const role = await readRole(tx, boardId, actor.userId)
    if (role !== 'owner' && role !== 'editor') throw new StorageError('BOARD_EDIT_DENIED')
    if (
      !board ||
      board.generation !== revision.generation ||
      board.head !== revision.head ||
      board.writerFence !== revision.writerFence
    )
      throw new StorageError('STALE_BOARD_REVISION')
    const { id, kind } = data.request
    const existing = await tx.query.aiJobs.findFirst({ where: eq(table.id, id) })
    if (existing) {
      if (
        existing.boardId !== boardId ||
        existing.requesterId !== actor.userId ||
        JSON.stringify(jobData.parse(existing.input).request) !== JSON.stringify(data.request)
      )
        throw new StorageError('DUPLICATE_OPERATION')
      return getAIJob(tx, actor.userId, id)
    }
    await checkCapacity(tx, boardId)
    await tx.insert(table).values({
      id,
      boardId,
      kind,
      generation: board.generation,
      inputHead: board.head,
      input: data,
      sessionDigest: actor.sessionDigest,
      requesterId: actor.userId,
    })
    await tx.execute(sql`notify ai_generate`)
    return getAIJob(tx, actor.userId, id)
  })
}
export function changeAIJob(
  db: Database,
  boardId: string,
  actor: Actor,
  id: string,
  command: 'cancel' | 'retry',
) {
  return db.transaction(async (tx) => {
    const [board] = await tx.select().from(boards).where(eq(boards.id, boardId)).for('update')
    await lockSession(tx, actor.sessionDigest, actor.userId)
    const [grant] = await tx
      .select()
      .from(boardMembers)
      .where(and(eq(boardMembers.boardId, boardId), eq(boardMembers.userId, actor.userId)))
      .for('share')
    if (!grant || !['owner', 'editor'].includes(grant.role))
      throw new StorageError('BOARD_EDIT_DENIED')
    if (command === 'retry') {
      const job = await loadAIJob(tx, boardId, id)
      if (!board || job.generation !== board.generation)
        throw new StorageError('STALE_BOARD_REVISION')
      await checkCapacity(tx, boardId)
    }
    const where = and(
      eq(table.id, id),
      eq(table.boardId, boardId),
      eq(table.requesterId, actor.userId),
      command === 'retry' ? eq(table.status, 'failed') : inArray(table.status, active),
    )
    const [row] = await tx
      .update(table)
      .set(
        command === 'retry'
          ? {
              status: 'queued',
              error: null,
              attempts: 0,
              sessionDigest: actor.sessionDigest,
              availableAt: sql`now()`,
              lease: null,
              output: null,
            }
          : { status: 'cancelled', lease: null, output: null },
      )
      .where(where)
      .returning({ id: table.id })
    if (!row) throw new StorageError('AI_CONFLICT')
    if (command === 'retry') await tx.execute(sql`notify ai_generate`)
    return getAIJob(tx, actor.userId, id)
  })
}
// The earliest due time includes leases. Use the database clock for delayed retries
// and reclaiming interrupted work, even if the worker and DB clocks differ.
export async function nextAIJob(db: Database) {
  const [job] = await db
    .select({
      id: table.id,
      waitMs: sql<number>`ceil(extract(epoch from (${table.availableAt}-now()))*1000)::double precision`,
    })
    .from(table)
    .where(pending)
    .orderBy(table.availableAt)
    .limit(1)
  return job
}
export function readyAIJobs(db: Database) {
  return db
    .select({ id: table.id, boardId: table.boardId })
    .from(table)
    .where(eq(table.status, 'applying'))
    .orderBy(table.availableAt)
    .limit(16)
}
export async function loadAIJob(db: Database, boardId: string, id: string) {
  const row = await db.query.aiJobs.findFirst({
    where: and(eq(table.boardId, boardId), eq(table.id, id)),
  })
  if (!row) throw new StorageError('AI_UNAVAILABLE')
  return row
}
export async function sharedAction(db: Database, id: string) {
  const row = await db.query.aiActions.findFirst({ where: eq(aiActions.id, id) })
  if (!row) throw new StorageError('AI_UNAVAILABLE')
  return row
}
export async function claimAI(db: Database, id: string) {
  const lease = randomUUID()
  const [row] = await db
    .update(table)
    .set({
      status: 'reading',
      lease,
      attempts: sql`${table.attempts}+1`,
      availableAt: sql`now()+interval '120 seconds'`,
      error: null,
    })
    .where(and(eq(table.id, id), due))
    .returning()
  return row && { ...row, lease }
}
type Claim = NonNullable<Awaited<ReturnType<typeof claimAI>>>
export async function progressAI(
  db: Database,
  job: Claim,
  status: AIStage,
  options: { error?: string; output?: Result; delay?: number } = {},
) {
  async function update(connection: Database) {
    const [current] = await connection
      .update(table)
      .set({
        status,
        error: options.error ?? null,
        output: options.output ?? null,
        ...(['generating', 'validating'].includes(status)
          ? { availableAt: sql`now()+interval '120 seconds'` }
          : {
              lease: null,
              availableAt: sql`now() + ${options.delay ?? 0}::integer * interval '1 millisecond'`,
            }),
      })
      .where(and(eq(table.id, job.id), eq(table.lease, job.lease)))
      .returning({ id: table.id })
    return !!current
  }
  if (status !== 'applying' && status !== 'queued') return update(db)
  return db.transaction(async (tx) => {
    const changed = await update(tx)
    if (changed)
      await tx.execute(status === 'applying' ? sql`notify ai_apply` : sql`notify ai_generate`)
    return changed
  })
}
export async function failApplication(
  db: Database,
  id: string,
  status: 'failed' | 'stale',
  reason: string,
) {
  await db
    .update(table)
    .set({ status, error: reason, output: null })
    .where(and(eq(table.id, id), eq(table.status, 'applying')))
}

export type AICommit = { id: string; before: unknown; after: unknown } | { undo: string }
import { and, eq, sql } from 'drizzle-orm'
import type { Database } from './client.js'
import { StorageError } from './errors.js'
import { aiActions, aiJobs, boardMembers, boards, boardUpdates, receipts } from './schema.js'
import { lockSession } from './sessions.js'

type PendingUpdate = Omit<typeof boardUpdates.$inferInsert, 'sequence' | 'createdAt'> & {
  ai?: AICommit
  sessionDigest?: string | null
  expectedHead: number
  writerFence: number
}

// The caller authenticates the actor and validates the CRDT change before this commit.
export function appendBoardUpdate(db: Database, pending: PendingUpdate) {
  return db.transaction(async (tx) => {
    const { expectedHead, writerFence, sessionDigest, ai, ...update } = pending
    // Lock the board and the grant together so a concurrent role change cannot race the append.
    const [current] = await tx
      .select({
        head: boards.head,
        generation: boards.generation,
        fence: boards.writerFence,
        role: boardMembers.role,
      })
      .from(boards)
      .innerJoin(boardMembers, eq(boardMembers.boardId, boards.id))
      .where(and(eq(boards.id, update.boardId), eq(boardMembers.userId, update.actorId)))
      .for('update')

    if (sessionDigest != null) await lockSession(tx, sessionDigest, update.actorId)
    if (!current || (current.role !== 'owner' && current.role !== 'editor')) {
      throw new StorageError('BOARD_EDIT_DENIED')
    }
    if (current.generation !== update.generation || current.fence !== writerFence) {
      throw new StorageError('STALE_BOARD_REVISION')
    }
    if (current.head !== expectedHead) {
      // A retry of a committed operation still carries the old head.
      const existing = await tx.query.boardUpdates.findFirst({
        columns: { sequence: true },
        where: and(
          eq(boardUpdates.boardId, update.boardId),
          eq(boardUpdates.operationId, update.operationId),
        ),
      })
      throw new StorageError(existing ? 'DUPLICATE_OPERATION' : 'STALE_BOARD_REVISION')
    }

    // Win the completion or reversal exactly once. A failure below rolls back
    // this transition, the receipt, the update and the new board head together.
    if (ai) {
      if ('undo' in ai) {
        const [reversed] = await tx
          .update(aiActions)
          .set({ reversedAt: new Date(), reversedBy: update.actorId })
          .where(and(eq(aiActions.id, ai.undo), sql`${aiActions.reversedAt} is null`))
          .returning({ id: aiActions.id })
        if (!reversed) throw new StorageError('AI_CONFLICT')
      } else {
        const [completed] = await tx
          .update(aiJobs)
          .set({ status: 'completed', output: null, error: null })
          .where(
            and(
              eq(aiJobs.id, ai.id),
              eq(aiJobs.boardId, update.boardId),
              eq(aiJobs.requesterId, update.actorId),
              eq(aiJobs.generation, update.generation),
              eq(aiJobs.status, 'applying'),
            ),
          )
          .returning({ id: aiJobs.id })
        if (!completed) throw new StorageError('AI_CANCELLED')
        await tx.insert(aiActions).values(ai)
      }
    }
    const sequence = current.head + 1
    const [inserted] = await tx
      .insert(boardUpdates)
      .values({ ...update, sequence })
      .onConflictDoNothing({ target: [boardUpdates.boardId, boardUpdates.operationId] })
      .returning({ sequence: boardUpdates.sequence })
    if (!inserted) throw new StorageError('DUPLICATE_OPERATION')
    const { boardId, generation, operationId, actorId, origin, requestKey } = update
    const [receipt] = await tx
      .insert(receipts)
      .values({ boardId, generation, operationId, actorId, origin, requestKey })
      .onConflictDoNothing()
      .returning({ operationId: receipts.operationId })
    if (!receipt) throw new StorageError('DUPLICATE_OPERATION')
    await tx.update(boards).set({ head: sequence }).where(eq(boards.id, update.boardId))
    return sequence
  })
}

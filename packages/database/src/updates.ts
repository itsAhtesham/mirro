import { and, eq } from 'drizzle-orm'
import type { Database } from './client.js'
import { boardMembers, boards, boardUpdates } from './schema.js'

type PendingUpdate = Omit<typeof boardUpdates.$inferInsert, 'sequence' | 'createdAt'> & {
  expectedHead: number
  writerFence: number
}

// The caller authenticates the actor and validates the CRDT change before this commit.
export function appendBoardUpdate(db: Database, pending: PendingUpdate) {
  return db.transaction(async (tx) => {
    const { expectedHead, writerFence, ...update } = pending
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

    if (!current || (current.role !== 'owner' && current.role !== 'editor')) {
      throw new Error('Board edit denied')
    }
    if (
      current.head !== expectedHead ||
      current.generation !== update.generation ||
      current.fence !== writerFence
    ) {
      throw new Error('Stale board revision')
    }

    const sequence = current.head + 1
    await tx.insert(boardUpdates).values({ ...update, sequence })
    await tx.update(boards).set({ head: sequence }).where(eq(boards.id, update.boardId))
    return sequence
  })
}

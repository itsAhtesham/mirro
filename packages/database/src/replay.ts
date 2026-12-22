import { and, asc, eq } from 'drizzle-orm'
import type { Database } from './client.js'
import { boardMembers, boards, boardUpdates } from './schema.js'

export async function readRole(db: Database, boardId: string, actorId: string) {
  const [grant] = await db
    .select({ role: boardMembers.role })
    .from(boardMembers)
    .where(and(eq(boardMembers.boardId, boardId), eq(boardMembers.userId, actorId)))
  return grant?.role
}

export async function loadHistory(db: Database, boardId: string) {
  return db.transaction(async (tx) => {
    const [board] = await tx.select().from(boards).where(eq(boards.id, boardId)).for('share')
    if (!board) throw new Error('Seed the demo board before starting sync')
    const log = await tx
      .select()
      .from(boardUpdates)
      .where(and(eq(boardUpdates.boardId, boardId), eq(boardUpdates.generation, board.generation)))
      .orderBy(asc(boardUpdates.sequence))
    if (log.length !== board.head || log.some((entry, i) => entry.sequence !== i + 1)) {
      throw new Error('Incomplete update log')
    }
    return { board, log }
  })
}

import { checksum } from './versions.js'
import { and, asc, eq, desc, gt } from 'drizzle-orm'
import type { Database } from './client.js'
import { boardMembers, boards, boardUpdates, checkpoints } from './schema.js'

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
    const candidates = await tx
      .select()
      .from(checkpoints)
      .where(and(eq(checkpoints.boardId, boardId), eq(checkpoints.generation, board.generation)))
      .orderBy(desc(checkpoints.sequence))
    const snapshot = candidates.find(
      (row) => row.sequence <= board.head && checksum(row.payload) === row.checksum,
    )
    if (!snapshot && board.generation > 1) throw new Error('Missing restore checkpoint')
    const start = snapshot?.sequence ?? 0
    const log = await tx
      .select()
      .from(boardUpdates)
      .where(
        and(
          eq(boardUpdates.boardId, boardId),
          eq(boardUpdates.generation, board.generation),
          gt(boardUpdates.sequence, start),
        ),
      )
      .orderBy(asc(boardUpdates.sequence))
    if (
      log.length + start !== board.head ||
      log.some((entry, i) => entry.sequence !== start + i + 1)
    ) {
      throw new Error('Incomplete update log')
    }
    return { board, log, snapshot }
  })
}

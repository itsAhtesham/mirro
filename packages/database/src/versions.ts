import { createHash } from 'node:crypto'
import { and, desc, eq, lt, lte } from 'drizzle-orm'
import type { Database } from './client.js'
import { boards, boardMembers, boardUpdates, checkpoints, versions } from './schema.js'
import { StorageError } from './errors.js'
import { lockSession } from './sessions.js'

type Revision = Pick<typeof boards.$inferSelect, 'generation' | 'head' | 'writerFence'>
type Actor = { userId: string; sessionDigest: string | null }
export function checksum(payload: Buffer) {
  return createHash('sha256').update(payload).digest('hex')
}
function capture(boardId: string, revision: Revision, payload: Buffer) {
  return {
    boardId,
    generation: revision.generation,
    sequence: revision.head,
    payload,
    checksum: checksum(payload),
  }
}
function sameWriter(current: Revision, expected: Revision) {
  return current.generation === expected.generation && current.writerFence === expected.writerFence
}

// The writer encoded a committed prefix. Later appends may have advanced the head.
export function compactBoard(db: Database, boardId: string, revision: Revision, payload: Buffer) {
  const snapshot = capture(boardId, revision, payload)
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(boards).where(eq(boards.id, boardId)).for('update')
    if (!current || !sameWriter(current, revision) || current.head < revision.head)
      throw new StorageError('STALE_BOARD_REVISION')
    const scope = and(
      eq(checkpoints.boardId, boardId),
      eq(checkpoints.generation, revision.generation),
    )
    const previous = await tx
      .select()
      .from(checkpoints)
      .where(scope)
      .orderBy(desc(checkpoints.sequence))
    const backup = previous.find((row) => checksum(row.payload) === row.checksum)
    if (backup && backup.sequence >= revision.head) return
    await tx
      .insert(checkpoints)
      .values(snapshot)
      .onConflictDoUpdate({
        target: [checkpoints.boardId, checkpoints.generation, checkpoints.sequence],
        set: { payload, checksum: snapshot.checksum },
      })
    // Retain the preceding checkpoint and every update needed to replay from it.
    if (!backup) return
    await tx.delete(checkpoints).where(and(scope, lt(checkpoints.sequence, backup.sequence)))
    await tx
      .delete(boardUpdates)
      .where(
        and(
          eq(boardUpdates.boardId, boardId),
          eq(boardUpdates.generation, revision.generation),
          lte(boardUpdates.sequence, backup.sequence),
        ),
      )
  })
}

const summary = {
  id: versions.id,
  label: versions.label,
  createdAt: versions.createdAt,
  generation: versions.generation,
  sequence: versions.sequence,
  actorId: versions.actorId,
}
export function listVersions(db: Database, boardId: string) {
  return db
    .select(summary)
    .from(versions)
    .where(eq(versions.boardId, boardId))
    .orderBy(desc(versions.createdAt), desc(versions.id))
}
export async function versionData(db: Database, boardId: string, id: string) {
  const [row] = await db
    .select()
    .from(versions)
    .where(and(eq(versions.boardId, boardId), eq(versions.id, id)))
  if (!row || checksum(row.payload) !== row.checksum) throw new StorageError('VERSION_UNAVAILABLE')
  return row.payload
}

async function lockRevision(
  tx: Database,
  boardId: string,
  actor: Actor,
  revision: Revision,
  restore: boolean,
) {
  const [current] = await tx
    .select({
      head: boards.head,
      generation: boards.generation,
      writerFence: boards.writerFence,
      role: boardMembers.role,
    })
    .from(boards)
    .innerJoin(boardMembers, eq(boardMembers.boardId, boards.id))
    .where(and(eq(boards.id, boardId), eq(boardMembers.userId, actor.userId)))
    .for('update')
  if (actor.sessionDigest !== null) await lockSession(tx, actor.sessionDigest, actor.userId)
  if (!current || (current.role !== 'owner' && (restore || current.role !== 'editor')))
    throw new StorageError('BOARD_EDIT_DENIED')
  if (!sameWriter(current, revision) || current.head !== revision.head)
    throw new StorageError('STALE_BOARD_REVISION')
}

export function saveVersion(
  db: Database,
  boardId: string,
  actor: Actor,
  revision: Revision,
  payload: Buffer,
  label: string,
) {
  return db.transaction(async (tx) => {
    await lockRevision(tx, boardId, actor, revision, false)
    const [saved] = await tx
      .insert(versions)
      .values({ ...capture(boardId, revision, payload), actorId: actor.userId, label })
      .returning(summary)
    return saved
  })
}

export function restoreVersion(
  db: Database,
  boardId: string,
  actor: Actor,
  revision: Revision,
  before: Buffer,
  id: string,
) {
  return db.transaction(async (tx) => {
    await lockRevision(tx, boardId, actor, revision, true)
    const payload = await versionData(tx, boardId, id)
    await tx.insert(versions).values({
      ...capture(boardId, revision, before),
      actorId: actor.userId,
      label: 'Before restore',
    })
    const next = {
      generation: revision.generation + 1,
      writerFence: revision.writerFence + 1,
      head: 0,
    }
    await tx.insert(checkpoints).values(capture(boardId, next, payload))
    await tx.update(boards).set(next).where(eq(boards.id, boardId))
    return { next, payload }
  })
}

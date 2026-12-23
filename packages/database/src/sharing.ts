import { randomBytes } from 'node:crypto'
import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm'
import type { Database } from './client.js'
import { StorageError } from './errors.js'
import { readRole } from './replay.js'
import { boardMembers, boards, shareLinks, users, workspaceMembers } from './schema.js'
import { digestToken, lockSession } from './sessions.js'
import { getBoard } from './workspaces.js'

type Role = typeof boardMembers.$inferSelect.role

// Serialize owner decisions on one board. Two owners cannot concurrently demote each other.
async function requireOwner(tx: Database, userId: string, boardId: string) {
  await tx.select({ id: boards.id }).from(boards).where(eq(boards.id, boardId)).for('no key update')
  if ((await readRole(tx, boardId, userId)) !== 'owner') throw new StorageError('BOARD_EDIT_DENIED')
}

export function setBoardRole(
  db: Database,
  boardId: string,
  actor: { userId: string; sessionDigest: string },
  target: string,
  role: Role,
) {
  return db.transaction(async (tx) => {
    await requireOwner(tx, actor.userId, boardId)
    await lockSession(tx, actor.sessionDigest, actor.userId)
    const current = await readRole(tx, boardId, target)
    if (!current) throw new StorageError('BOARD_EDIT_DENIED')
    if (current === 'owner' && role !== 'owner') {
      const owners = await tx
        .select({ id: boardMembers.userId })
        .from(boardMembers)
        .where(and(eq(boardMembers.boardId, boardId), eq(boardMembers.role, 'owner')))
        .limit(2)
      if (owners.length < 2) throw new StorageError('LAST_OWNER')
    }
    await tx
      .update(boardMembers)
      .set({ role })
      .where(and(eq(boardMembers.boardId, boardId), eq(boardMembers.userId, target)))
  })
}

const active = and(
  isNull(shareLinks.revokedAt),
  isNull(shareLinks.acceptedAt),
  gt(shareLinks.expiresAt, sql`clock_timestamp()`),
)
const linkFields = { id: shareLinks.id, role: shareLinks.role, expiresAt: shareLinks.expiresAt }

export async function listAccess(tx: Database, userId: string, boardId: string) {
  await requireOwner(tx, userId, boardId)
  const members = await tx
    .select({
      id: users.id,
      displayName: users.displayName,
      email: users.email,
      role: boardMembers.role,
    })
    .from(boardMembers)
    .innerJoin(users, eq(users.id, boardMembers.userId))
    .where(eq(boardMembers.boardId, boardId))
    .orderBy(asc(users.displayName), asc(users.id))
  const links = await tx
    .select(linkFields)
    .from(shareLinks)
    .where(and(eq(shareLinks.boardId, boardId), active))
    .orderBy(asc(shareLinks.expiresAt))
  return { members, links }
}

export async function issueLink(
  tx: Database,
  userId: string,
  boardId: string,
  role: Exclude<Role, 'owner'>,
) {
  await requireOwner(tx, userId, boardId)
  const token = randomBytes(32).toString('hex')
  const [saved] = await tx
    .insert(shareLinks)
    .values({ boardId, role, digest: digestToken(token), expiresAt: sql`now()+interval '7 days'` })
    .returning(linkFields)
  if (!saved) throw new Error('Invitation creation failed')
  return { ...saved, token }
}

export async function revokeLink(tx: Database, userId: string, boardId: string, id: string) {
  await requireOwner(tx, userId, boardId)
  const [link] = await tx
    .update(shareLinks)
    .set({ revokedAt: sql`now()` })
    .where(and(eq(shareLinks.id, id), eq(shareLinks.boardId, boardId), active))
    .returning({ id: shareLinks.id })
  if (!link) throw new StorageError('LINK_UNAVAILABLE')
}

export async function acceptLink(tx: Database, userId: string, token: string) {
  // Claiming and revocation compete on the same row. A failed join rolls back the claim.
  const [link] = await tx
    .update(shareLinks)
    .set({ acceptedAt: sql`now()` })
    .where(and(eq(shareLinks.digest, digestToken(token)), active))
    .returning({ boardId: shareLinks.boardId, role: shareLinks.role })
  if (!link || link.role === 'owner') throw new StorageError('LINK_UNAVAILABLE')
  const [board] = await tx
    .select({ workspaceId: boards.workspaceId })
    .from(boards)
    .where(eq(boards.id, link.boardId))
  if (!board) throw new StorageError('LINK_UNAVAILABLE')
  await tx
    .insert(workspaceMembers)
    .values({ workspaceId: board.workspaceId, userId })
    .onConflictDoNothing()
  const [member] = await tx
    .insert(boardMembers)
    .values({ boardId: link.boardId, userId, role: link.role })
    .onConflictDoNothing()
    .returning({ id: boardMembers.userId })
  if (!member) throw new StorageError('ALREADY_MEMBER')
  return getBoard(tx, userId, link.boardId)
}

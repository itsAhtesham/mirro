import { and, asc, eq, lte, sql } from 'drizzle-orm'
import { randomBytes } from 'node:crypto'
import type { Database } from './client.js'
import { normalizeEmail } from './email.js'
import { boardMembers, boards, sessions, users, workspaceMembers, workspaces } from './schema.js'
import { digestToken } from './sessions.js'

type User = Pick<typeof users.$inferSelect, 'id' | 'email' | 'displayName'>

async function issueSession(tx: Database, user: User, board: string) {
  const token = randomBytes(32).toString('hex')
  await tx
    .delete(sessions)
    .where(and(eq(sessions.userId, user.id), lte(sessions.expiresAt, sql`now()`)))
  const [saved] = await tx
    .insert(sessions)
    .values({
      digest: digestToken(token),
      userId: user.id,
      expiresAt: sql`now() + interval '1 hour'`,
    })
    .returning({ expiresAt: sessions.expiresAt })
  if (!saved) throw new Error('Session creation failed')
  const { id, email, displayName } = user
  return {
    token,
    user: { id, email, displayName },
    board,
    expiresAt: saved.expiresAt.toISOString(),
  }
}

export async function registerAccount(
  db: Database,
  input: { email: string; displayName: string; passwordHash: string },
) {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({ ...input, email: normalizeEmail(input.email) })
      .onConflictDoNothing({ target: users.email })
      .returning({ id: users.id, email: users.email, displayName: users.displayName })
    if (!user) return undefined
    // Give each account a private board so the first sync never uses a demo identity.
    const [workspace] = await tx
      .insert(workspaces)
      .values({ name: 'Personal', creatorId: user.id })
      .returning({ id: workspaces.id })
    if (!workspace) throw new Error('Workspace creation failed')
    await tx.insert(workspaceMembers).values({ workspaceId: workspace.id, userId: user.id })
    const [board] = await tx
      .insert(boards)
      .values({ workspaceId: workspace.id, title: 'Idea board' })
      .returning({ id: boards.id })
    if (!board) throw new Error('Board creation failed')
    await tx.insert(boardMembers).values({ boardId: board.id, userId: user.id, role: 'owner' })
    return issueSession(tx, user, board.id)
  })
}

export async function findAccount(db: Database, email: string) {
  const [account] = await db
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(eq(users.email, normalizeEmail(email)))
  return account
}

export async function startSession(db: Database, user: User) {
  return db.transaction(async (tx) => {
    const [board] = await tx
      .select({ id: boards.id })
      .from(boards)
      .innerJoin(boardMembers, eq(boards.id, boardMembers.boardId))
      .where(and(eq(boardMembers.userId, user.id), eq(boardMembers.role, 'owner')))
      .orderBy(asc(boards.createdAt), asc(boards.id))
      .limit(1)
    if (!board) throw new Error('No personal board')
    return issueSession(tx, user, board.id)
  })
}

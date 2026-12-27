import { and, asc, eq, lte, sql } from 'drizzle-orm'
import { randomBytes, randomUUID } from 'node:crypto'
import type { Database } from './client.js'
import { normalizeEmail } from './email.js'
import { boardMembers, boards, sessions, users } from './schema.js'
import { createWorkspace, createBoard } from './workspaces.js'
import { digestToken, resolveSession } from './sessions.js'

type User = Pick<typeof users.$inferSelect, 'id' | 'email' | 'displayName'>

async function issueSession(tx: Database, user: User, board: string | null, prefix = '') {
  const token = prefix + randomBytes(32).toString('hex')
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
    const workspace = await createWorkspace(tx, user.id, 'Personal')
    const board = await createBoard(tx, user.id, workspace.id, 'Idea board')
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
    return issueSession(tx, user, board?.id ?? null)
  })
}

export async function restoreSession(db: Database, token: string) {
  const session = await resolveSession(db, digestToken(token))
  if (!session) return
  const [user] = await db
    .select({ id: users.id, email: users.email, displayName: users.displayName })
    .from(users)
    .where(eq(users.id, session.userId))
  if (user) return { user, token, expiresAt: session.expiresAt.toISOString(), board: null }
}

// Use the normal membership checks and session expiry. Fixtures have no password.
export function createEvaluation(db: Database) {
  return db.transaction(async (tx) => {
    const key = randomUUID()
    async function principal(role: string) {
      const [user] = await tx
        .insert(users)
        .values({ email: key + '-' + role + '@eval.invalid', displayName: 'Evaluation ' + role })
        .returning({ id: users.id, email: users.email, displayName: users.displayName })
      if (!user) throw new Error('Evaluation principal missing')
      return user
    }
    const owner = await principal('owner')
    const workspace = await createWorkspace(tx, owner.id, 'Evaluation')
    const board = await createBoard(tx, owner.id, workspace.id, 'Evaluation board')
    async function token(role: 'editor' | 'commenter' | 'viewer') {
      const user = await principal(role)
      await tx.insert(boardMembers).values({ boardId: board.id, userId: user.id, role })
      return (await issueSession(tx, user, board.id, 'eval_')).token
    }
    return {
      board_id: board.id,
      owner_token: (await issueSession(tx, owner, board.id, 'eval_')).token,
      editor_token: await token('editor'),
      commenter_token: await token('commenter'),
      viewer_token: await token('viewer'),
    }
  })
}

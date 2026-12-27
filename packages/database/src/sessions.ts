import { createHash } from 'node:crypto'
import { and, eq, gt, sql } from 'drizzle-orm'
import type { Database } from './client.js'
import { sessions, users } from './schema.js'
import { StorageError } from './errors.js'

export function digestToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

function active(digest: string) {
  return and(eq(sessions.digest, digest), gt(sessions.expiresAt, sql`clock_timestamp()`))
}

export async function resolveSession(db: Database, digest: string) {
  const [session] = await db
    .select({
      userId: sessions.userId,
      expiresAt: sessions.expiresAt,
      displayName: users.displayName,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(active(digest))
  return session
}

export async function revokeSession(db: Database, digest: string) {
  const removed = await db
    .delete(sessions)
    .where(active(digest))
    .returning({ userId: sessions.userId })
  return removed.length === 1
}

// Logout deletes this row. Hold a shared lock until the board append commits,
// so a write that waited behind logout cannot use the earlier session check.
export async function lockSession(tx: Database, digest: string, userId: string) {
  const [session] = await tx
    .select({ id: sessions.userId })
    .from(sessions)
    .where(and(active(digest), eq(sessions.userId, userId)))
    .for('share')
  if (!session) throw new StorageError('UNAUTHORIZED')
}

// Workspace handlers run authorization and data changes in the same transaction.
export function withSession<T>(
  db: Database,
  token: string,
  run: (tx: Database, userId: string) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    const digest = digestToken(token)
    const [session] = await tx
      .select({ userId: sessions.userId })
      .from(sessions)
      .where(active(digest))
      .for('share')
    if (!session) throw new StorageError('UNAUTHORIZED')
    return run(tx, session.userId)
  })
}

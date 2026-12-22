import { waitForBlockedWriter } from './revocation.js'
import { eq } from 'drizzle-orm'
import assert from 'node:assert/strict'
import { digestToken, schema, type Database } from '../src/index.js'

export async function verifyStorage(db: Database, userId: string, token: string) {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId))
  assert.ok(user?.passwordHash?.startsWith('$argon2id$'))
  const [row] = await db
    .select()
    .from(schema.sessions)
    .where(eq(schema.sessions.digest, digestToken(token)))
  assert.ok(row && row.userId === userId && row.digest !== token)
  assert.equal(row.expiresAt.getTime() - row.createdAt.getTime(), 3600000)
}

export async function expireSession(db: Database, token: string, expiresAt = new Date(0)) {
  await db
    .update(schema.sessions)
    .set({ expiresAt })
    .where(eq(schema.sessions.digest, digestToken(token)))
}

// Hold the board lock until a request that passed the HTTP check is blocked
// inside the append transaction. Logout must still take effect before the write.
export async function logoutDuringWrite(
  db: Database,
  boardId: string,
  write: () => Promise<Response>,
  logout: () => Promise<Response>,
) {
  const { pending } = await db.transaction(async (tx) => {
    await tx.select().from(schema.boards).where(eq(schema.boards.id, boardId)).for('update')
    const pending = write()
    await waitForBlockedWriter(tx)
    assert.equal((await logout()).status, 204)
    return { pending }
  })
  assert.equal((await pending).status, 401)
}

import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import {
  acceptLink,
  digestToken,
  issueLink,
  readRole,
  revokeLink,
  schema,
  StorageError,
  type Database,
} from '../src/index.js'

export async function checkInvitations(db: Database, board: string, owner: string, guest: string) {
  const issue = () => db.transaction((tx) => issueLink(tx, owner, board, 'viewer'))
  const claim = (token: string) => db.transaction((tx) => acceptLink(tx, guest, token))
  const expired = await issue()
  const [row] = await db
    .update(schema.shareLinks)
    .set({ expiresAt: new Date(0) })
    .where(eq(schema.shareLinks.id, expired.id))
    .returning()
  assert.ok(row && row.digest === digestToken(expired.token))
  await assert.rejects(claim(expired.token), { code: 'LINK_UNAVAILABLE' })

  const link = await issue()
  const results = await Promise.allSettled([
    claim(link.token),
    db.transaction((tx) => revokeLink(tx, owner, board, link.id)),
  ])
  const failures = results.filter((result) => result.status === 'rejected')
  assert.equal(failures.length, 1)
  assert.ok(
    failures[0]?.reason instanceof StorageError && failures[0].reason.code === 'LINK_UNAVAILABLE',
  )
  const role = await readRole(db, board, guest)
  assert.equal(role, results[0].status === 'fulfilled' ? 'viewer' : undefined)
  await assert.rejects(claim(link.token), { code: 'LINK_UNAVAILABLE' })
}

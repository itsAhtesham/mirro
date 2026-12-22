import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { and, eq, sql } from 'drizzle-orm'
import { appendBoardUpdate, schema, StorageError, type Database } from '../src/index.js'

const { boards, boardUpdates, boardMembers } = schema

// Confirm that another backend is actually blocked by this transaction before releasing it.
export async function waitForBlockedWriter(tx: Database) {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const { rows } = await tx.execute(sql`
      SELECT 1 FROM pg_locks
      WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
    `)
    if (rows.length) return
    await delay(10)
  }
  assert.fail('No overlapping lock wait observed')
}

export async function verifyRevocation(db: Database, boardId: string) {
  const [editor] = await db
    .select()
    .from(boardMembers)
    .where(and(eq(boardMembers.boardId, boardId), eq(boardMembers.role, 'editor')))
  assert.ok(editor)
  const grant = and(eq(boardMembers.boardId, boardId), eq(boardMembers.userId, editor.userId))
  const setRole = (connection: Database, role: 'editor' | 'viewer') =>
    connection.update(boardMembers).set({ role }).where(grant).execute()
  const update = {
    boardId,
    actorId: editor.userId,
    generation: 1,
    expectedHead: 2,
    writerFence: 0,
    operationId: randomUUID(),
    origin: 'test',
    payload: Buffer.from([3]),
  }
  async function verifyState(sequence: number) {
    const [membership] = await db.select().from(boardMembers).where(grant)
    const [board] = await db.select().from(boards).where(eq(boards.id, boardId))
    assert.equal(membership?.role, 'viewer')
    assert.equal(board?.head, sequence)
    assert.equal(await db.$count(boardUpdates, eq(boardUpdates.boardId, boardId)), sequence)
  }

  // Using db inside a transaction callback checks out a separate pool connection.
  const { write } = await db.transaction(async (tx) => {
    await setRole(tx, 'viewer')
    const write = Promise.allSettled([appendBoardUpdate(db, update)])
    await waitForBlockedWriter(tx)
    return { write }
  })
  const [result] = await write
  assert.ok(result.status === 'rejected' && result.reason instanceof StorageError)
  assert.equal(result.reason.code, 'BOARD_EDIT_DENIED')
  await verifyState(2)

  // Hold the authorized append open until the downgrade is waiting for its grant lock.
  await setRole(db, 'editor')
  const { downgrade } = await db.transaction(async (tx) => {
    assert.equal(await appendBoardUpdate(tx, update), 3)
    const downgrade = setRole(db, 'viewer')
    await waitForBlockedWriter(tx)
    return { downgrade }
  })
  await downgrade
  await verifyState(3)
  await assert.rejects(
    appendBoardUpdate(db, { ...update, expectedHead: 3, operationId: randomUUID() }),
    { name: 'StorageError', code: 'BOARD_EDIT_DENIED' },
  )
  await verifyState(3)
}

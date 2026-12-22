import { verifyRevocation } from './revocation.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { DatabaseError } from 'pg'
import { eq } from 'drizzle-orm'
import {
  appendBoardUpdate,
  connectDatabase,
  schema,
  normalizeEmail,
  StorageError,
  type StorageErrorCode,
  type Database,
} from '../src/index.js'

const { users, workspaces, workspaceMembers, boards, boardMembers, boardUpdates } = schema

function storageFailure(code: StorageErrorCode) {
  return (error: unknown) => error instanceof StorageError && error.code === code
}

function uniqueViolation(constraint: string) {
  return (error: unknown) =>
    error instanceof Error &&
    error.cause instanceof DatabaseError &&
    error.cause.code === '23505' &&
    error.cause.constraint === constraint
}

async function verifyEmails(db: Database) {
  const insert = (email: string) =>
    db.insert(users).values({ email, displayName: 'Email test' }).execute()
  for (const value of [
    '',
    ' ',
    '\t',
    '\r\n',
    '\u00a0',
    '\u2003',
    '\ufeff',
    '\tuser@example.com',
    'u ser@example.com',
    'USER@example.com',
  ]) {
    await assert.rejects(
      insert(value),
      (error: unknown) =>
        error instanceof Error &&
        error.cause instanceof DatabaseError &&
        error.cause.code === '23514' &&
        error.cause.constraint === 'canonical_email',
    )
  }
  await assert.rejects(
    insert(normalizeEmail('\tOWNER.1@Mirro.invalid\n')),
    uniqueViolation('users_email_unique'),
  )
}

async function verifyFixtures(db: Database) {
  const accounts = await db.select().from(users)
  assert.equal(accounts.length, 8)
  assert.ok(accounts.every((account) => account.passwordHash === null))
  assert.equal(await db.$count(workspaces), 2)
  const spaces = await db.select().from(workspaceMembers)
  const grants = await db.select().from(boardMembers)
  assert.equal(spaces.length, 8)
  assert.equal(grants.length, 8)
  assert.equal(new Set(grants.map((row) => row.userId)).size, 8)
  const allBoards = await db.select().from(boards)
  assert.equal(allBoards.length, 2)
  for (const board of allBoards) {
    const team = grants.filter((g) => g.boardId === board.id)
    assert.deepEqual(team.map((g) => g.role).sort(), ['commenter', 'editor', 'owner', 'viewer'])
    assert.deepEqual(
      team.map((g) => g.userId).sort(),
      spaces
        .filter((m) => m.workspaceId === board.workspaceId)
        .map((m) => m.userId)
        .sort(),
    )
  }

  const [membership] = spaces
  const owner = grants.find((g) => g.role === 'owner')
  assert.ok(membership && owner)
  await assert.rejects(
    db.insert(workspaceMembers).values(membership).execute(),
    uniqueViolation('workspace_members_workspace_id_user_id_pk'),
  )
  await assert.rejects(
    db.insert(boardMembers).values(owner).execute(),
    uniqueViolation('board_members_board_id_user_id_pk'),
  )

  return { owner, grants }
}

export async function exerciseDatabase(url: string) {
  const { db, close } = connectDatabase(url)
  try {
    const { owner, grants } = await verifyFixtures(db)
    await verifyEmails(db)
    const update = {
      boardId: owner.boardId,
      actorId: owner.userId,
      operationId: randomUUID(),
      payload: Buffer.from([0, 1, 128, 255]),
      origin: 'test',
      generation: 1,
      expectedHead: 0,
      writerFence: 0,
    }
    for (const member of grants.filter(
      (g) => g.boardId !== owner.boardId || ['viewer', 'commenter'].includes(g.role),
    )) {
      await assert.rejects(
        appendBoardUpdate(db, { ...update, actorId: member.userId }),
        storageFailure('BOARD_EDIT_DENIED'),
      )
    }
    for (const stale of [{ generation: 2 }, { writerFence: 1 }, { expectedHead: 1 }]) {
      await assert.rejects(
        appendBoardUpdate(db, { ...update, ...stale }),
        storageFailure('STALE_BOARD_REVISION'),
      )
    }
    assert.equal(await appendBoardUpdate(db, update), 1)
    await assert.rejects(
      appendBoardUpdate(db, { ...update, expectedHead: 1 }),
      storageFailure('DUPLICATE_OPERATION'),
    )
    await assert.rejects(appendBoardUpdate(db, update), storageFailure('DUPLICATE_OPERATION'))
    const [first] = await db.select().from(boardUpdates)
    assert.ok(first)
    await assert.rejects(
      db
        .insert(boardUpdates)
        .values({ ...first, sequence: 2 })
        .execute(),
      uniqueViolation('board_operation'),
    )
    await assert.rejects(
      db
        .insert(boardUpdates)
        .values({ ...first, operationId: randomUUID() })
        .execute(),
      uniqueViolation('board_updates_board_id_generation_sequence_pk'),
    )

    assert.equal(await db.$count(boardUpdates), 1)
    const [board] = await db.select().from(boards).where(eq(boards.id, owner.boardId))
    assert.equal(board?.head, 1)
    const editor = grants.find((g) => g.boardId === owner.boardId && g.role === 'editor')
    assert.ok(editor)
    // Two writers have staged against the same head. Only one can commit.
    const writes = await Promise.allSettled(
      [owner, editor].map((member) =>
        appendBoardUpdate(db, {
          ...update,
          actorId: member.userId,
          operationId: randomUUID(),
          expectedHead: 1,
        }),
      ),
    )
    assert.equal(writes.filter((w) => w.status === 'fulfilled' && w.value === 2).length, 1)
    assert.ok(
      writes.some(
        (w) => w.status === 'rejected' && storageFailure('STALE_BOARD_REVISION')(w.reason),
      ),
    )
    return update
  } finally {
    await close()
  }
}

export async function verifyRecovery(
  url: string,
  original: Awaited<ReturnType<typeof exerciseDatabase>>,
) {
  const { db, close } = connectDatabase(url)
  try {
    const log = await db.select().from(boardUpdates).orderBy(boardUpdates.sequence)
    assert.deepEqual(
      log.map((row) => row.sequence),
      [1, 2],
    )
    assert.equal(log[0]?.operationId, original.operationId)
    assert.deepEqual(log[0]?.payload, original.payload)
    const [board] = await db.select().from(boards).where(eq(boards.id, original.boardId))
    assert.equal(board?.head, 2)
    await verifyRevocation(db, original.boardId)
  } finally {
    await close()
  }
}

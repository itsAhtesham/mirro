import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import type { Database } from './client.js'
import { StorageError } from './errors.js'
import { boards, boardMembers, comments, notifications, threads, users } from './schema.js'
import { lockSession } from './sessions.js'

type Post = { id: string; body: string; mentions: string[] }
type Anchor = { objectId: string; objectType: string; x: number; y: number }
type Target = { threadId: string } | { anchor: Anchor | undefined; objectId: string }
type Revision = Pick<typeof boards.$inferSelect, 'generation' | 'head' | 'writerFence'>

async function membership(tx: Database, boardId: string, userId: string) {
  const [member] = await tx
    .select({ role: boardMembers.role })
    .from(boardMembers)
    .where(and(eq(boardMembers.boardId, boardId), eq(boardMembers.userId, userId)))
    .for('share')
  if (!member) throw new StorageError('BOARD_EDIT_DENIED')
  return member.role
}

export async function readDiscussion(tx: Database, userId: string, boardId: string) {
  await membership(tx, boardId, userId)
  const members = await tx
    .select({ id: users.id, displayName: users.displayName })
    .from(boardMembers)
    .innerJoin(users, eq(users.id, boardMembers.userId))
    .where(eq(boardMembers.boardId, boardId))
    .orderBy(asc(users.displayName), asc(users.id))
  const rows = await tx
    .select({
      threadId: threads.id,
      objectId: threads.objectId,
      objectType: threads.objectType,
      x: threads.x,
      y: threads.y,
    })
    .from(threads)
    .where(eq(threads.boardId, boardId))
    .orderBy(desc(threads.createdAt))
  const posts = await tx
    .select({
      id: comments.id,
      threadId: comments.threadId,
      author: users.displayName,
      body: comments.body,
      createdAt: comments.createdAt,
      mentions: sql<unknown>`coalesce((select json_agg(u.display_name order by u.id) from notifications n join users u on u.id=n.recipient_id where n.comment_id=${comments.id}), '[]'::json)`,
    })
    .from(comments)
    .innerJoin(threads, eq(threads.id, comments.threadId))
    .innerJoin(users, eq(users.id, comments.authorId))
    .where(eq(threads.boardId, boardId))
    .orderBy(asc(comments.createdAt), asc(comments.id))
  return { members, threads: rows, comments: posts }
}

// Serialize retries on the board row. A lost response may be retried after the
// original object disappeared. Check the receipt before testing the live anchor.
async function post(
  tx: Database,
  boardId: string,
  authorId: string,
  target: Target,
  input: Post,
  revision?: Revision,
) {
  const [board] = await tx.select().from(boards).where(eq(boards.id, boardId)).for('no key update')
  if (!board || (await membership(tx, boardId, authorId)) === 'viewer')
    throw new StorageError('BOARD_EDIT_DENIED')
  const [prior] = await tx
    .select({
      threadId: comments.threadId,
      authorId: comments.authorId,
      body: comments.body,
      objectId: threads.objectId,
    })
    .from(comments)
    .innerJoin(threads, eq(threads.id, comments.threadId))
    .where(and(eq(comments.id, input.id), eq(threads.boardId, boardId)))
  if (prior) {
    const previous = await tx
      .select({ userId: notifications.recipientId })
      .from(notifications)
      .where(eq(notifications.commentId, input.id))
      .orderBy(asc(notifications.recipientId))
    const sameTarget =
      'threadId' in target
        ? prior.threadId === target.threadId && prior.threadId !== input.id
        : prior.threadId === input.id && prior.objectId === target.objectId
    if (
      !sameTarget ||
      prior.authorId !== authorId ||
      prior.body !== input.body ||
      previous.length !== input.mentions.length ||
      previous.some((m, i) => m.userId !== input.mentions[i])
    )
      throw new StorageError('DUPLICATE_OPERATION')
    return { threadId: prior.threadId, commentId: input.id }
  }
  if (input.mentions.length) {
    const members = await tx
      .select({ id: boardMembers.userId })
      .from(boardMembers)
      .where(and(eq(boardMembers.boardId, boardId), inArray(boardMembers.userId, input.mentions)))
      .for('share')
    if (members.length !== input.mentions.length) throw new StorageError('MENTION_UNAVAILABLE')
  }
  let threadId: string
  if ('threadId' in target) threadId = target.threadId
  else {
    if (
      !revision ||
      board.writerFence !== revision.writerFence ||
      board.generation !== revision.generation ||
      board.head !== revision.head
    )
      throw new StorageError('STALE_BOARD_REVISION')
    if (!target.anchor) throw new StorageError('DISCUSSION_UNAVAILABLE')
    threadId = input.id
    const [saved] = await tx
      .insert(threads)
      .values({ id: threadId, boardId, ...target.anchor })
      .onConflictDoNothing()
      .returning({ id: threads.id })
    if (!saved) throw new StorageError('DUPLICATE_OPERATION')
  }
  const [saved] = await tx
    .insert(comments)
    .values({
      id: input.id,
      authorId,
      threadId,
      body: input.body,
      createdAt: sql`clock_timestamp()`,
    })
    .onConflictDoNothing()
    .returning({ id: comments.id })
  if (!saved) throw new StorageError('DUPLICATE_OPERATION')
  if (input.mentions.length)
    await tx
      .insert(notifications)
      .values(input.mentions.map((recipientId) => ({ recipientId, commentId: input.id })))
  return { threadId, commentId: input.id }
}

export function createThread(
  db: Database,
  actor: { userId: string; sessionDigest: string },
  boardId: string,
  revision: Revision,
  input: Post & { objectId: string },
  anchor?: Anchor,
) {
  return db.transaction(async (tx) => {
    await lockSession(tx, actor.sessionDigest, actor.userId)
    return post(tx, boardId, actor.userId, { objectId: input.objectId, anchor }, input, revision)
  })
}

export async function replyToThread(tx: Database, userId: string, threadId: string, input: Post) {
  const [thread] = await tx
    .select({ boardId: threads.boardId })
    .from(threads)
    .where(eq(threads.id, threadId))
  if (!thread) throw new StorageError('DISCUSSION_UNAVAILABLE')
  return post(tx, thread.boardId, userId, { threadId }, input)
}

// The current grant is part of every inbox query, including mark-as-read.
function inbox(tx: Database, userId: string) {
  return tx
    .select({
      commentId: comments.id,
      threadId: threads.id,
      boardId: boards.id,
      title: boards.title,
      author: users.displayName,
      body: comments.body,
      createdAt: comments.createdAt,
      read: sql<boolean>`${notifications.readAt} is not null`,
    })
    .from(notifications)
    .innerJoin(comments, eq(comments.id, notifications.commentId))
    .innerJoin(users, eq(users.id, comments.authorId))
    .innerJoin(threads, eq(threads.id, comments.threadId))
    .innerJoin(boards, eq(boards.id, threads.boardId))
    .innerJoin(
      boardMembers,
      and(eq(boardMembers.boardId, boards.id), eq(boardMembers.userId, userId)),
    )
}
export function listMentions(tx: Database, userId: string) {
  return inbox(tx, userId)
    .where(eq(notifications.recipientId, userId))
    .orderBy(desc(comments.createdAt), desc(comments.id))
}
export async function markMentionRead(tx: Database, userId: string, commentId: string) {
  const match = and(eq(notifications.recipientId, userId), eq(notifications.commentId, commentId))
  const [event] = await inbox(tx, userId).where(match).for('share', { of: boardMembers })
  if (!event) throw new StorageError('DISCUSSION_UNAVAILABLE')
  if (!event.read)
    await tx
      .update(notifications)
      .set({ readAt: sql`coalesce(${notifications.readAt},now())` })
      .where(match)
}

import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { commentInput, threadInput, discussion, inboxItem } from '../packages/shared/src/index.js'
const id = randomUUID()
const valid = { id, body: '   Review 📝  ' }
it('uses the original request ID and normalizes repeated mention IDs', () => {
  const a = randomUUID(),
    b = randomUUID()
  expect(commentInput.parse({ ...valid, mentions: [a, b, a, a.toUpperCase()] })).toEqual({
    id,
    body: 'Review 📝',
    mentions: [a, b].sort(),
  })
  expect(commentInput.parse(valid).mentions).toEqual([])
  expect(threadInput.parse({ ...valid, objectId: a }).objectId).toBe(a)
})
it('rejects empty, oversized or malformed posts and client claims about identity', () => {
  for (const body of ['   ', '\0', '\ud800', 'A'.repeat(2001), 42, null]) {
    expect(commentInput.safeParse({ id, body }).success).toBe(false)
  }
  for (const extra of [
    { mentions: [id, 'invalid'] },
    { mentions: Array(21).fill(id) },
    { authorId: id },
    { role: 'owner' },
    { createdAt: new Date().toISOString() },
  ]) {
    expect(commentInput.safeParse({ ...valid, ...extra }).success).toBe(false)
  }
  expect(commentInput.safeParse({ ...valid, id: 'bad' }).success).toBe(false)
  expect(threadInput.safeParse(valid).success).toBe(false)
})
it('checks board membership fields and inbox payloads on receipt', () => {
  expect(
    discussion.safeParse({ members: [{ displayName: 'Ada', id }], threads: [], comments: [] })
      .success,
  ).toBe(true)
  expect(
    discussion.safeParse({
      members: [{ displayName: 'Ada', id, email: 'private' }],
      threads: [],
      comments: [],
    }).success,
  ).toBe(false)
  expect(
    inboxItem.safeParse({
      commentId: id,
      threadId: id,
      boardId: id,
      title: 'Design',
      body: 'pending',
      author: 'Lin',
      createdAt: new Date().toISOString(),
      read: 0,
    }).success,
  ).toBe(false)
})

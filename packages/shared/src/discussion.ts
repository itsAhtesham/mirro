import { z } from 'zod'
import { resourceId } from './workspaces.js'

const body = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine((text) => !text.includes('\0') && !/\p{Surrogate}/u.test(text))
export const commentInput = z.strictObject({
  id: resourceId,
  body,
  mentions: z
    .array(resourceId)
    .max(20)
    .default([])
    .transform((ids) => [...new Set(ids)].sort()),
})
export const threadInput = commentInput.extend({ objectId: resourceId })
export type CommentInput = z.infer<typeof commentInput>
export const commentReceipt = z.strictObject({ threadId: resourceId, commentId: resourceId })
const member = z.strictObject({ id: resourceId, displayName: z.string() })
const anchor = z.strictObject({
  threadId: resourceId,
  objectId: resourceId,
  objectType: z.string(),
  x: z.number(),
  y: z.number(),
})
export const discussion = z.strictObject({
  members: member.array(),
  threads: anchor.array(),
  comments: z.array(
    z.strictObject({
      id: resourceId,
      threadId: resourceId,
      author: z.string(),
      body,
      createdAt: z.iso.datetime(),
      mentions: z.array(z.string()),
    }),
  ),
})
export type Discussion = z.infer<typeof discussion>
export const inboxItem = z.strictObject({
  commentId: resourceId,
  threadId: resourceId,
  boardId: resourceId,
  title: z.string(),
  author: z.string(),
  body,
  createdAt: z.iso.datetime(),
  read: z.boolean(),
})
export type InboxItem = z.infer<typeof inboxItem>

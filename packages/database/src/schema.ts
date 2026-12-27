import { sql } from 'drizzle-orm'
import {
  check,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core'

const binary = customType<{ data: Buffer }>({ dataType: () => 'bytea' })
const createdAt = () => timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
const id = () => uuid('id').primaryKey().defaultRandom()

export const boardRole = pgEnum('board_role', ['owner', 'editor', 'commenter', 'viewer'])

export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email').notNull().unique(),
    displayName: text('display_name').notNull(),
    // A fixture account has no password and cannot use password sign-in.
    passwordHash: text('password_hash'),
    createdAt: createdAt(),
  },
  (t) => [
    // Match ECMAScript whitespace explicitly across PostgreSQL locales.
    check(
      'canonical_email',
      sql`${t.email} <> '' AND ${t.email} = lower(${t.email})
      AND ${t.email} !~ U&'[\\0009-\\000D\\0020\\00A0\\1680\\2000-\\200A\\2028\\2029\\202F\\205F\\3000\\FEFF]'`,
    ),
  ],
)

export const workspaces = pgTable('workspaces', {
  id: id(),
  name: text('name').notNull(),
  creatorId: uuid('creator_id')
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
})

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId] }),
    index('workspace_members_by_user').on(t.userId),
  ],
)

export const boards = pgTable(
  'boards',
  {
    id: id(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    title: text('title').notNull(),
    generation: integer('generation').notNull().default(1),
    head: integer('head').notNull().default(0),
    writerFence: integer('writer_fence').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index('boards_by_workspace').on(t.workspaceId),
    check(
      'valid_board_revision',
      sql`${t.generation} > 0 AND ${t.head} >= 0 AND ${t.writerFence} >= 0`,
    ),
  ],
)

export const boardMembers = pgTable(
  'board_members',
  {
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    role: boardRole('role').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.boardId, t.userId] }),
    index('board_members_by_user').on(t.userId),
  ],
)

export const boardUpdates = pgTable(
  'board_updates',
  {
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id),
    generation: integer('generation').notNull(),
    sequence: integer('sequence').notNull(),
    operationId: uuid('operation_id').notNull(),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => users.id),
    origin: text('origin').notNull(),
    requestKey: text('request_key'),
    payload: binary('payload').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.boardId, t.generation, t.sequence] }),
    unique('board_operation').on(t.boardId, t.operationId),
    check('positive_update_revision', sql`${t.generation} > 0 AND ${t.sequence} > 0`),
  ],
)

export const sessions = pgTable(
  'sessions',
  {
    digest: text('digest').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    index('sessions_by_user').on(t.userId),
    check('session_digest', sql`${t.digest} ~ '^[0-9a-f]{64}$'`),
  ],
)

export const shareLinks = pgTable(
  'share_links',
  {
    id: id(),
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    digest: text('digest').notNull().unique(),
    role: boardRole('role').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  },
  (t) => [
    index('links_by_board').on(t.boardId),
    check('link_role', sql`${t.role} <> 'owner'`),
    check('link_digest', sql`${t.digest} ~ '^[0-9a-f]{64}$'`),
  ],
)

// Keep request identity even when the binary update has been compacted.
export const receipts = pgTable(
  'receipts',
  {
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id),
    generation: integer('generation').notNull(),
    operationId: uuid('operation_id').notNull(),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => users.id),
    origin: text('origin').notNull(),
    requestKey: text('request_key'),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.operationId] })],
)

function snapshotColumns() {
  return {
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id),
    generation: integer('generation').notNull(),
    sequence: integer('sequence').notNull(),
    payload: binary('payload').notNull(),
    checksum: text('checksum').notNull(),
  }
}
export const versions = pgTable(
  'versions',
  {
    id: id(),
    ...snapshotColumns(),
    label: text('label').notNull(),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('versions_by_board').on(t.boardId, t.createdAt)],
)

export const checkpoints = pgTable('checkpoints', snapshotColumns(), (t) => [
  primaryKey({ columns: [t.boardId, t.generation, t.sequence] }),
])

// Objects live inside Yjs. A restore may temporarily detach a discussion.
export const threads = pgTable(
  'threads',
  {
    id: id(),
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id),
    objectId: uuid('object_id').notNull(),
    objectType: text('object_type').notNull(),
    x: integer('x').notNull(),
    y: integer('y').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('threads_by_object').on(t.boardId, t.objectId)],
)

export const comments = pgTable(
  'comments',
  {
    id: id(),
    threadId: uuid('thread_id')
      .notNull()
      .references(() => threads.id),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id),
    body: text('body').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('comments_by_thread').on(t.threadId, t.createdAt),
    check('comment_length', sql`length(${t.body}) between 1 and 2000`),
  ],
)

// A mention is the inbox event. One row per recipient and post limits retries.
export const notifications = pgTable(
  'notifications',
  {
    commentId: uuid('comment_id')
      .notNull()
      .references(() => comments.id),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => users.id),
    readAt: timestamp('read_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.commentId, t.recipientId] }),
    index('inbox_by_recipient').on(t.recipientId, t.readAt),
  ],
)

// The job row is also the transactional outbox. Redis carries only its UUID.
export const aiJobs = pgTable(
  'ai_jobs',
  {
    id: id(),
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id),
    requesterId: uuid('requester_id')
      .notNull()
      .references(() => users.id),
    sessionDigest: text('session_digest').notNull(),
    generation: integer('generation').notNull(),
    inputHead: integer('input_head').notNull(),
    kind: text('kind').notNull(),
    status: text('status').notNull().default('queued'),
    input: jsonb('input').notNull(),
    output: jsonb('output'),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    lease: uuid('lease'),
    availableAt: timestamp('available_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('ai_dispatch').on(t.status, t.availableAt),
    index('ai_by_board').on(t.boardId, t.createdAt),
  ],
)
export const aiActions = pgTable('ai_actions', {
  id: uuid('id')
    .primaryKey()
    .references(() => aiJobs.id),
  before: jsonb('before').notNull(),
  after: jsonb('after').notNull(),
  reversedBy: uuid('reversed_by').references(() => users.id),
  reversedAt: timestamp('reversed_at', { withTimezone: true }),
  createdAt: createdAt(),
})

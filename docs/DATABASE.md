# Storage and recovery design

## Phase 5 sharing

The [share link migration](../packages/database/migrations/0004_share_links.sql) stores the digest of a random 32-byte token. A constraint excludes owner grants. [Acceptance and revocation](../packages/database/src/sharing.ts) both conditionally update the same unexpired, unused row. Accepting adds workspace and board membership in the same transaction. A duplicate membership rolls back the claim. Access to other boards requires its own grant.

Role management takes a board row lock before checking owner membership and counting the remaining owners. This serializes competing demotions. The grant remains outside Yjs and an access change leaves the board revision untouched.

## Phase 4 sessions

The [sessions migration](../packages/database/migrations/0003_account_sessions.sql) stores the SHA-256 digest of a random 32-byte bearer token, its user and timestamps. PostgreSQL sets the one-hour expiration. Logout deletes the session row. Subsequent sign-ins remove expired rows for that account. [Registration](../packages/database/src/accounts.ts) inserts the user, private workspace, board, memberships and session in one transaction. The unique email constraint settles racing registrations.

The writer checks the session when dequeuing a request. After obtaining the board and membership locks, the append transaction [locks the active session](../packages/database/src/sessions.ts) for the same actor. A logout that commits first prevents the pending append. If the append acquires the session lock first, logout waits until that transaction finishes. A failed session check returns `UNAUTHORIZED`.

## Implemented in Phase 2

The [Drizzle schema](../packages/database/src/schema.ts) and [initial migration](../packages/database/migrations/0000_initial_storage.sql) define users, workspaces, workspace members, boards, board members and board updates. After changing the schema, run `pnpm db:generate`, review the generated SQL and commit it with its migration metadata. Apply pending migrations with `pnpm db:migrate`. Keep applied migrations immutable.

The [append transaction](../packages/database/src/updates.ts) locks the board and membership, checks owner or editor access, and compares the expected sequence, generation and writer fence. It inserts the binary update and advances the board head atomically. A concurrent writer with an outdated head must reload and restage. PostgreSQL rejects duplicate sequence numbers within a board generation and duplicate operation IDs across a board's generations.

The caller must authenticate the actor and validate the update. The storage test uses opaque bytes. The browser integration exercises the Yjs writer.

## Phase 3 replay and retries

The [third migration](../packages/database/migrations/0002_request_key.sql) adds a nullable `request_key` to preserve older rows. For new demo writes it holds a SHA-256 digest of the original socket bytes or the validated REST command. The [writer](../apps/sync/src/writer.ts) acknowledges a retry only when the operation ID, actor, kind and digest match a receipt. It checks current access first.

[Replay](../packages/database/src/replay.ts) takes a shared board lock and checks that sequences in the active generation run from 1 to the recorded head. The writer rebuilds the document and receipts from these rows. Preserve receipts separately before compacting the log or switching generations in Phase 9.

## Phase 2.1 storage rules

Use [normalizeEmail](../packages/database/src/email.ts) for registration and account lookup. The project treats addresses as case-insensitive, trims surrounding whitespace and rejects empty keys or remaining whitespace. Address syntax and ownership verification belong to authentication. The [second migration](../packages/database/migrations/0001_canonical_email.sql) validates existing records against the stronger constraint. Resolve any invalid legacy rows or conflicting account identities before retrying a failed migration. The migration never merges accounts automatically.

Callers can match [StorageError](../packages/database/src/errors.ts) by code.

| Code | Writer behaviour |
| --- | --- |
| `BOARD_EDIT_DENIED` | Stop. Recheck current access before offering any retry. |
| `STALE_BOARD_REVISION` | Reload the generation, head and writer fence before staging the change again. |
| `DUPLICATE_OPERATION` | The operation ID already exists on this board. Verify actor and input against a durable receipt before treating a retry as successful. |

Authorization is checked before operation lookup. Generation and writer ownership checks take priority over retry detection. Unexpected database errors propagate to the caller.

## Planned storage model

The remaining tables and workflows below describe the target design. The brief requires snapshots, incremental updates, compaction and restorable history. Table names and retention policies are design choices.

## Relationships

Use opaque IDs, UTC timestamps and foreign keys. Scope all board queries by authorized board ID. The pairs and triples below are unique keys unless otherwise noted.

| Tables | Key fields and constraints |
| --- | --- |
| users, workspaces | User ID and unique normalized email, password hash, display name. Workspace ID and creator ID. |
| workspace_members, boards | Membership by (workspace, user). Board ID, workspace ID, title, generation, head sequence, writer fence and latest snapshot reference. |
| board_members, share_links | Role by (board, user). Link ID, board, token digest, granted role, expiry and revocation time. Keep at least one owner. |
| board_updates | (board, generation, sequence), actor, origin, binary Yjs update, operation ID and timestamp. Index in replay order. |
| operations | (board, operation ID), generation, actor, request fingerprint, sequence and result. Retain retry receipts independently of compaction. |
| snapshots, versions | Snapshot ID, board, generation, through-sequence, binary state and integrity checksum. Version ID, board, immutable snapshot reference, author, label and time. Index by board and descending time. |
| threads, comments | Thread ID, board, object ID and last anchor. Comment ID, thread, author, text and time. Index by board and object, then thread and time. |
| mentions, notifications | (comment, mentioned user). Notification ID, recipient, comment, read time. Deduplicate by recipient and event. Index unread items by recipient. |
| ai_jobs, ai_actions | Job ID, requester, board, generation, input revision, input selection, status, progress and error. One action per successful job with before/after values, affected IDs and undo status. |
| outbox | Event ID, kind, payload reference and delivery state. Retry undispatched jobs and notifications after process failure. |

Object IDs live inside the board document. Comments reference those IDs logically. Preserve detached threads if an object disappears. Reattach only when its original ID returns. Never use coordinates as identity.

## Durable write

1. Stage a validated mutation in the board writer. Lock the board row and confirm current generation, head, writer fence and actor permissions.
2. Return the saved result for an identical authorized retry. Reject reuse of an operation ID with a different actor or payload.
3. Insert the binary update, advance the head and store the receipt in one transaction. Include action metadata and job completion for AI edits.
4. After commit, update the live document, broadcast and acknowledge. If publication fails, reload from the durable head before accepting more edits.

## Compaction and restore

Capture a consistent snapshot through sequence N. Verify decoding and replay against the expected board. Publish the pointer atomically, retaining all updates after N. Prune the covered prefix only when no retained version or recovery reader needs it. Use self-contained snapshots for named versions. Keep checksums and a recoverable prior checkpoint with its required tail.

Before restore, authorize the owner and save the current state as a version. Load the selected snapshot into a new generation, atomically switch the head and notify clients to reload. Fence stale sessions and jobs. Preserve unsent offline work for manual recovery. Membership and comment history remain outside the restored canvas.

## Acceptance evidence

Test a crash before commit, a crash after commit before broadcast, duplicate delivery, compaction during writes, corrupted snapshot fallback and restore after restart. Compare object IDs and field values against a full replay. Measure a cold 2,000-object load against the under-2-second target.

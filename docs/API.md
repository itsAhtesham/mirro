# HTTP and realtime contracts

## Account sessions · Phases 4–5

Use `pnpm dev:auth` for local accounts. The [authentication routes](../apps/api/src/auth/routes.ts) use JSON and send `Cache-Control: no-store`. These are Mirro application routes. The competition hooks below remain separate.

| Route | Input | Success |
| --- | --- | --- |
| POST `/api/auth/register` | `displayName`, `email`, `password` | 201 with a new account, session and private board |
| POST `/api/auth/login` | `email`, `password` | 200 with an independent session for the account |
| POST `/api/auth/restore` | Browser cookie and exact origin | 200 with the original session and expiry |
| GET `/api/auth/me` | Bearer token | 200 with `userId` and `expiresAt` |
| POST `/api/auth/logout` | Bearer token | 204 after revoking only this session |

Registration and login return `{token, expiresAt, user: {id, email, displayName}, board}`. The board field can be null on login and restore. Membership determines which boards the dashboard shows. The [shared schemas](../packages/shared/src/auth.ts) trim names and emails. Email uniqueness ignores case. Passwords preserve spaces and accept 15–128 Unicode code points. Invalid input returns 400, duplicate registration 409, invalid credentials 401 and throttled requests 429.

Send `Authorization: Bearer <token>` to protected HTTP routes. For `/sync/{board_id}`, the browser origin must match `PUBLIC_ORIGIN`. Send the token in the first JSON message with `kind` set to `join`. Sync checks sessions before sending state and again on operations and broadcasts. Presence subscribers also recheck the session and board membership every three seconds. The expiry timer still applies to every authenticated socket. Keep bearer credentials out of URLs.

Browser registration and login from `PUBLIC_ORIGIN` also set a host-only `HttpOnly`, `SameSite=Strict` cookie scoped to `/api/auth`. Use HTTPS in production. The cookie has `Secure` in production or on HTTPS. Only restore authenticates by cookie. It requires the configured origin and rechecks the session in PostgreSQL. Logout revokes the bearer session and clears a matching cookie.

## Workspaces and sharing · Phase 5

Implemented [workspace handlers](../apps/api/src/workspaces.ts) and [role changes](../apps/sync/src/routes.ts) require an active bearer session. These policies are Mirro product choices. Workspace and board names are trimmed to 1–80 UTF-16 units.

| Method and route | Behaviour |
| --- | --- |
| GET or POST `/api/workspaces` | List memberships, or create with `{name}` and join as creator. |
| GET or POST `/api/workspaces/{id}/boards` | List only joined boards. The workspace creator can create one with `{title}` and becomes its owner. |
| GET `/api/boards/{id}` | Read title, workspace ID and current role as a member. |
| GET `/api/boards/{id}/access` | Owners can list members and pending links without tokens. |
| POST `/api/boards/{id}/links` | Owners supply `{role}` for editor, commenter or viewer. Returns 201 with a single-use token, ID, role and expiry. |
| DELETE `/api/boards/{id}/links/{link_id}` | Owners can revoke a pending invitation, returning 204. |
| POST `/api/invitations/accept` | Submit `{token}` to join the workspace and just that board. Unavailable links return 404. Existing members receive 409 and keep their current role. |
| PATCH `/api/boards/{id}/members/{user_id}` | Owners set `{role}` for a member, including promoting another owner. Success returns 204. Demoting the last owner returns 409. |

The browser places the invitation in a URL fragment and sends it in the acceptance body after confirmation. Treat the full link as private. Revoking a pending link stops future use. Manage an accepted member through their role.

## Local board demo · Phases 3–7

Only `pnpm dev:board` enables the demo in the standard development commands. It uses the first seeded board and lets anyone on the local demo choose a test role. Keep the demo private.

- Send a JSON string (`"owner"`, `"editor"` or `"viewer"`) to `POST /api/demo/session`. It returns `{board, token}`. Restarting sync replaces these temporary tokens.
- Send `Authorization: Bearer <token>` to `GET /api/boards/{board_id}/objects`. Owners and editors can POST any of the six types to that path or PATCH fields at `/api/boards/{board_id}/objects/{id}`. See the [input schemas](../packages/crdt/src/protocol.ts). An optional UUID `Idempotency-Key` identifies a retry and becomes the object ID on creation. Reusing a key with another actor, command or payload returns 409.
- Open `/sync/{board_id}` and send a `join` message with the token. The server returns `state` with the generation, current role and base64 Yjs data. Each `edit` carries a UUID, generation and base64 update. A committed edit produces an `update` broadcast and an `ack` for its sender. A rejected demo edit produces an `error` and closes the connection. Account sessions can keep a read subscription after a write denial.

The demo normalizes object and operation UUIDs to lowercase before lookup and request comparison. Bearer tokens remain case-sensitive. A client retrying an unconfirmed creation must reuse both the key and original body. POST and PATCH reject unpaired UTF-16 surrogates and direct text values over 4,096 UTF-16 units. GET can return [longer merged text](CRDT.md#phase-31-editing-rules).

### Local drawing fields · Phase 7

All six types accept the common creation fields. Coordinates give the centre. POST and PATCH accept width and height from 1 to 2,000 board units inclusive. The canvas keeps its default tool sizes and an 80-unit minimum for new drawings. A connector can also provide `from` and `to` UUIDs for two distinct visible objects on this board. Both must be present together. A connector cannot target another connector. Omitting both creates a free line. GET computes attached line bounds from the current endpoints, so a horizontal or vertical span can be zero. PATCH can change labels and free geometry. Endpoint references are fixed at creation. The local writer checks access before resolving a reference.

## Local evaluation and presence

Set `EVAL_ENABLED=true` in account mode in the API and sync processes. Set it when starting or building the web app to include the join screen. With the flag off the API returns 404 for session creation and sync refuses evaluation tokens. Signed-in accounts retain their ordinary board endpoints. The original local demo stays separate.

An empty POST to `/api/eval/session` provisions an isolated board, four passwordless users and four opaque hour-long sessions in one PostgreSQL transaction. The response contains only the five fields below and uses `Cache-Control: no-store`. The API permits 60 session requests per client IP per minute in one process. Evaluation tokens use a distinct prefix. Account login and workspace endpoints accept ordinary sessions. Owner and editor may mutate objects. Commenter and viewer may read them and publish transient pointer positions. Evaluation users cannot administer memberships. A cross-board request fails even with an owner token.

Open `/#eval/<board_id>` and enter the board token. The browser retains it in memory and sends it inside the socket join message. Leave or refresh to clear it. Keep it out of links and logs.

To receive presence, set `presence: true` on `join`. The server sends a `peer` event containing `{id, name, point}` per remote tab. The name comes from the authenticated principal. Send `{"kind":"cursor","point":{"x":5,"y":15}}` in board coordinates or set `point` to null on pointer exit. Extra identity fields fail validation. The server sends `leave` with the connection ID when it closes. Presence never advances the board revision. The server rechecks idle access and pings for broken connections. One board writer owns each in-memory room.

## Required evaluation surface · S1–S2

Keep paths and field names exact. Enable `EVAL_ENABLED` for evaluation and isolate generated boards from regular users. Avoid extra login steps for the evaluator.

### POST /api/eval/session

Create one board with four users. S1 specifies no request fields. Accept an empty request. Return the following keys with fresh values. All IDs and tokens in these examples are placeholders.

```json
{
  "board_id": "b1",
  "owner_token": "<owner>",
  "editor_token": "<editor>",
  "commenter_token": "<commenter>",
  "viewer_token": "<viewer>"
}
```

Send `Authorization: Bearer <token>` on the following board requests. Use JSON for request and response bodies. Allow the evaluator to open the same board in multiple browsers. The captures give no required browser login URL or token handoff convention.

### GET /api/boards/{board_id}/objects

Read the current committed board through sync. Include at least the illustrated fields for every object.

```json
{"objects":[{"id":"o1","type":"sticky","x":20,"y":30,"w":160,"h":120,"text":"Review"}]}
```

### POST /api/boards/{board_id}/objects

Create one object. Allowed types are `sticky`, `rect`, `ellipse`, `text`, `connector` and `frame`. Accept the common payload for each type without requiring additional client fields.

```json
{"type":"sticky","x":20,"y":30,"w":160,"h":120,"text":"Review"}
```

Return the new ID.

```json
{"id":"o1"}
```

### PATCH /api/boards/{board_id}/objects/{id}

Update only supplied fields. Preserve unspecified fields and stable identity. S1 leaves the response unspecified. Proposed response is 200 with the updated object.

```json
{"x":42,"text":"Reviewed"}
```

All writes use the same CRDT as browser edits. Concurrent requests must appear live without refreshing. Generate operation IDs on the server when omitted. Do not require custom evaluation headers.

## Permissions

The screenshots require server enforcement and name the four roles. The specific grants below are product decisions. Phase 5 enforces board reads, object edits and access management. Phase 8 adds presence for all four roles. Phase 9 adds named versions. Phase 10 adds threads and in-app mention notifications.

| Capability | Owner | Editor | Commenter | Viewer |
| --- | --- | --- | --- | --- |
| Read board, threads and presence | Yes | Yes | Yes | Yes |
| Comment and mention | Yes | Yes | Yes | No |
| Edit objects, run AI and undo AI | Yes | Yes | No | No |
| Manage access, share links and restore | Yes | No | No | No |

Return 401 for missing or invalid credentials, 403 for a denied capability, 404 for unavailable resources, 400 for malformed input and 409 for stale generations or conflicting commands. Avoid leaking cross-board data. Recheck access on socket writes, background work and retries.

## Board versions · Phase 9

Use an authenticated board session. Every route checks membership on the requested board. Evaluation sessions cannot access history. A version summary includes `id`, `label`, `createdAt`, `generation`, `sequence` and `actorId`.

| Method and board path | Access | Result |
| --- | --- | --- |
| GET `/api/boards/{id}/versions` | All board roles | 200 with a `versions` array, newest first |
| POST `/api/boards/{id}/versions` | Owner or editor | Send `{label}` with 1–80 trimmed characters. Returns 201 with a summary |
| GET `/api/boards/{id}/versions/{version_id}` | All board roles | 200 with the saved `objects` for preview |
| POST `/api/boards/{id}/versions/{version_id}/restore` | Owner | Preserve the current board and return 200 with the new `generation` |

Object POST and PATCH accept an optional `X-Board-Generation` header. The browser includes it on creation. A stale generation returns 409. Socket submissions always require the joined generation. A restore disconnects subscribers to force a fresh join.

## Comments and mentions · Phase 10

Use the board session as a bearer token. In account mode, gated evaluation users also have board-scoped discussion access. Owners, editors and commenters can start threads and reply. All current members can read. Comment permission and canvas edit permission are checked separately. The [runtime schemas](../packages/shared/src/discussion.ts) define exact inputs and response fields. These routes are local product decisions for M5.

| Method and path | Behaviour |
| --- | --- |
| GET `/api/boards/{id}/threads` | Returns `members` with IDs and display names, `threads` with object IDs and original anchors, and `comments` with authors, text, mentioned names and creation times. |
| POST `/api/boards/{id}/threads` | Supply `{id, objectId, body, mentions}`. The writer resolves the visible object on this board. The first comment ID also identifies the new thread. |
| POST `/api/threads/{id}/comments` | Supply `{id, body, mentions}`. Replies are allowed on detached threads. |
| GET `/api/notifications` | Lists mentions for this session's user on boards the user can still read, newest first. |
| PATCH `/api/notifications/{comment_id}` | Mark the caller’s own mention read. Returns 204 on first and subsequent reads. |

Both POSTs return 201 and `{threadId, commentId}`. Supply a fresh UUID for `id` and reuse it on retries. The server trims the text, requires 1–2,000 UTF-16 units and checks up to 20 member IDs in `mentions`. Omitting the array selects nobody. Repeated IDs collapse to one recipient. Entering a name as plain text creates no delivery. The server determines the author. The browser refreshes discussions and the inbox five seconds after each response. Opening the inbox starts a fresh request.

Invalid payloads return 400. A viewer write or a nonmember request returns 403. Missing objects, missing threads and inaccessible inbox items return 404. A conflicting request ID, changed board revision during anchoring or invalid recipient returns 409. A failed post rolls back all related rows.

## AI jobs · Phase 11

Use the existing bearer session. Owners and editors can submit jobs and reverse completed actions. Board viewers and commenters can inspect progress. Each POST to the job collection needs a client-created UUID `id`. Reuse the same UUID and normalized input when repeating an unconfirmed submission. Reuse with another actor, input or board returns 409. Check [the schemas](../packages/shared/src/ai.ts) for exact fields.

| Method and path | Request or result |
| --- | --- |
| POST `/api/boards/{id}/ai/jobs` | Returns 202 with an `AIJob` immediately. Use `{kind:"cluster", id, ids}`, `{kind:"diagram", id, prompt}` or `{kind:"summary", id}`. |
| GET `/api/ai/jobs/{job_id}` | Returns a single job for a current board member. Unknown or inaccessible jobs return 404. |
| GET `/api/boards/{id}/ai/jobs` | Returns up to 50 recent jobs, newest first. |
| POST `/api/boards/{id}/ai/jobs/{job_id}/cancel` | The original requester may cancel unfinished work while they can edit. |
| POST `/api/boards/{id}/ai/jobs/{job_id}/retry` | The original requester may retry a failed job in the same board generation. |
| POST `/api/boards/{id}/ai/actions/{job_id}/undo` | Owner or editor may undo a clean result. Repeated reversal returns the existing result. Later conflicting work returns 409. |

The response exposes the request ID, board and actor IDs, generation, kind, timestamp, attempt count, current state, a safe error code, affected object IDs and reversal information. The server keeps raw inputs, provider responses, session digests and undo data private. If role checks fail, the operation returns 403. Invalid requests return 400. Capacity limits return 429. A stale job requires recapturing the source through a new request. See [job recovery](AI.md#failure-handling).

For WebSocket access at `/sync/{board_id}`, authenticate before sending board data. Negotiate generation, exchange missing Yjs updates and relay ephemeral presence. Acknowledge durably accepted edits. Reject stale generations and unauthorized mutations. See [CRDT design](CRDT.md).

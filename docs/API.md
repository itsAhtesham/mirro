# HTTP and realtime contracts

## Account sessions · Phase 4

Use `pnpm dev:auth` for local accounts. The [authentication routes](../apps/api/src/auth/routes.ts) use JSON and send `Cache-Control: no-store`. These are Mirro application routes. The competition hooks below remain separate.

| Route | Input | Success |
| --- | --- | --- |
| POST `/api/auth/register` | `displayName`, `email`, `password` | 201 with a new account, session and private board |
| POST `/api/auth/login` | `email`, `password` | 200 with an independent session for the account |
| GET `/api/auth/me` | Bearer token | 200 with `userId` and `expiresAt` |
| POST `/api/auth/logout` | Bearer token | 204 after revoking only this session |

Registration and login return `{token, expiresAt, user: {id, email, displayName}, board}`. The [shared schemas](../packages/shared/src/auth.ts) trim names and emails. Email uniqueness ignores case. Passwords preserve spaces and accept 15–128 Unicode code points. Invalid input returns 400, duplicate registration 409, invalid credentials 401 and throttled requests 429.

Send `Authorization: Bearer <token>` to protected HTTP routes. For `/sync/{board_id}`, the browser origin must match `PUBLIC_ORIGIN`. Send the token in the first JSON message with `kind` set to `join`. Sync checks sessions before sending state and again on operations and broadcasts. An idle socket opened elsewhere detects logout on its next operation or broadcast, or closes at expiry. Credentials never belong in URLs.

## Local sticky demo · Phase 3

Only `pnpm dev:board` enables the demo in the standard development commands. It uses the first seeded board and lets anyone on the local demo choose a test role. Keep the demo private. The evaluation surface below remains planned for Phase 8.

- Send a JSON string (`"owner"`, `"editor"` or `"viewer"`) to `POST /api/demo/session`. It returns `{board, token}`. Restarting sync replaces these temporary tokens.
- Send `Authorization: Bearer <token>` to `GET /api/boards/{board_id}/objects`. Owners and editors can POST a sticky to that path or PATCH fields at `/api/boards/{board_id}/objects/{id}`. See the [input schemas](../packages/crdt/src/protocol.ts). An optional UUID `Idempotency-Key` identifies a retry and becomes the object ID on creation. Reusing a key with another actor, command or payload returns 409.
- Open `/sync/{board_id}` and send a `join` message with the token. The server returns `state` with the generation, edit permission and base64 Yjs data. Each `edit` carries a UUID, generation and base64 update. A committed edit produces an `update` broadcast and an `ack` for its sender. A rejected edit produces an `error` and closes the connection.

The demo normalizes object and operation UUIDs to lowercase before lookup and request comparison. Bearer tokens remain case-sensitive. A client retrying an unconfirmed creation must reuse both the key and original body. POST and PATCH reject unpaired UTF-16 surrogates and direct text values over 4,096 UTF-16 units. GET can return [longer merged text](CRDT.md#phase-31-editing-rules).

## Required evaluation surface · S1–S2

Keep paths and field names exact. Use an environment flag on the deployment. The proposed name is `EVAL_ENABLED`. Enable it for evaluation and isolate generated boards from regular users. Avoid extra login steps for the evaluator.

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

## Proposed permissions

The screenshots require server enforcement and name the four roles. The specific grants below are product decisions.

| Capability | Owner | Editor | Commenter | Viewer |
| --- | --- | --- | --- | --- |
| Read board, threads and presence | Yes | Yes | Yes | Yes |
| Comment and mention | Yes | Yes | Yes | No |
| Edit objects, run AI and undo AI | Yes | Yes | No | No |
| Manage access, share links and restore | Yes | No | No | No |

Return 401 for missing or invalid credentials, 403 for a denied capability, 404 for unavailable resources, 400 for malformed input and 409 for stale generations or conflicting commands. Avoid leaking cross-board data. Recheck access on socket writes, background work and retries.

## Proposed application routes

These routes support the UI and may evolve independently of the four evaluation calls.

| Method and route | Purpose |
| --- | --- |
| POST /api/auth/register, POST /api/auth/login | Create an account or authenticate |
| GET or POST /api/workspaces | List accessible workspaces or create one |
| GET or POST /api/workspaces/{id}/boards | List boards or create one |
| POST /api/boards/{id}/links, DELETE /api/boards/{id}/links/{link_id} | Issue or revoke a role-scoped link |
| PATCH /api/boards/{id}/members/{user_id} | Change a board role |
| GET or POST /api/boards/{id}/threads | Read discussions or start one on an object |
| POST /api/threads/{id}/comments, GET /api/notifications | Reply with mentions or read notifications |
| GET or POST /api/boards/{id}/versions, POST /api/boards/{id}/versions/{version_id}/restore | List, save or restore a version |
| POST /api/boards/{id}/ai/jobs, GET /api/ai/jobs/{job_id} | Start work and poll progress |
| POST /api/boards/{id}/ai/actions/{action_id}/undo | Request one shared inverse edit |

For WebSocket access at `/sync/{board_id}`, authenticate before sending board data. Negotiate generation, exchange missing Yjs updates and relay ephemeral presence. Acknowledge durably accepted edits. Reject stale generations and unauthorized mutations. See [CRDT design](CRDT.md).

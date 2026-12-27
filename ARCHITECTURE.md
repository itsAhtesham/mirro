# Mirro architecture

Open the [live board app](https://mirro-production-7b29cc7e.up.railway.app/) or follow the [two-browser walkthrough](README.md#test-logins).

**One writer per board orders and commits canvas edits.** This includes REST requests from the automated evaluator, WebSocket edits, AI results and shared undo.

## System diagram

```mermaid
flowchart TD
    Browser["Browser · React, Yjs, IndexedDB"] -->|HTTPS and WSS| Edge["Railway HTTPS edge"]
    subgraph App["Railway app service · one replica"]
        Proxy["Caddy"]
        Web["Built web assets"]
        API["Fastify API"]
        Sync["Sync server · one writer per active board"]
        Worker["Background AI worker"]
        Proxy -->|static files| Web
        Proxy -->|HTTP| API
        Proxy <-->|WebSocket| Sync
        API -->|local board requests| Sync
    end
    Edge <--> Proxy
    API <-->|accounts, workspaces, permissions, discussions| DB[("Private PostgreSQL")]
    Sync <-->|updates, snapshots, versions, AI actions| DB
    Worker <-->|job leases, progress and results| DB
    Worker <-->|model request and structured output| Model["Groq"]
```

Railway exposes one HTTPS origin. [Caddy](infra/Caddyfile) serves the built React app and forwards HTTP and WebSocket traffic. The [launcher](scripts/railway.ts) migrates the database and checks the API, sync server and worker before starting Caddy. These processes share one application container. The second Railway service is PostgreSQL with a persistent volume. The worker can wait for the model without blocking an editor's next drag.

See the [Railway deployment guide](docs/DEPLOYMENT.md#railway-package) for the routing, migration and health checks.

## Data model

The [PostgreSQL schema](packages/database/src/schema.ts) stores identities, permissions and history. A [Yjs document](packages/crdt/src/board.ts) stores the current canvas. A shape has a stable ID across moves and text edits, so a discussion or connector can follow it.

| Records | Relationship and purpose |
| --- | --- |
| `users`, `sessions` | A user can have multiple sessions. PostgreSQL stores a digest of each opaque session token. |
| `workspaces`, `workspace_members`, `boards` | Membership links a user to a workspace. Each board belongs to one workspace. |
| `board_members`, `share_links` | A user has one role on a given board. Accepting a one-use invitation grants access to that board. |
| `board_updates`, `receipts` | An update stores binary Yjs changes, actor, operation ID and sequence within a board generation. Receipts let the writer recognize a retry after compaction. |
| `checkpoints`, `versions` | Checkpoints limit the number of changes to replay on open. Owners and editors can name a version. Only an owner can restore it. |
| `threads`, `comments`, `notifications` | A thread stores the object ID and its location at creation. Replies belong to the thread. A mention creates an inbox entry for the recipient. |
| `ai_jobs`, `ai_actions` | A job records the input, requester, generation, status and attempts. A completed action stores the before and after values for shared undo. |

## How edits sync and recover

The Yjs document maps an object ID to a `Y.Map`. Position and size occupy separate fields. The label is a `Y.Text`. Alice drags a sticky while Bob edits its text offline. On reconnect, Alice's coordinates and Bob's text can both survive. If they set the same coordinate concurrently, Yjs resolves that field to one consistent value. Cursors and names are [temporary presence](apps/sync/src/presence.ts) and stay out of the saved document.

1. **Local edit.** The [board client](apps/web/src/board/client.ts) renders a change immediately. The [offline cache](apps/web/src/board/offline.ts) stores the replica and pending operations in IndexedDB. Reconnection merges the server state and replays unacknowledged edits from the same generation.
2. **Access and ordering.** The [socket handler](apps/sync/src/sockets.ts) authenticates the session. The [API](apps/api/src/boards.ts) forwards object requests to the [same sync service](apps/sync/src/routes.ts). The [writer](apps/sync/src/writer.ts) serializes changes per board and validates edits on a copy of the live document.
3. **Commit and broadcast.** The [database transaction](packages/database/src/updates.ts) checks permissions and the expected board revision, records the edit and advances the board head. Sync publishes the committed change to connected browsers. A viewer can observe the update but cannot write it.
4. **Recovery.** On startup, [replay](packages/database/src/replay.ts) loads a verified checkpoint and applies the later updates in order. [Compaction](packages/database/src/versions.ts) keeps a previous checkpoint and the updates needed to recover from it. Restoring a named version starts a new generation. The client keeps incompatible offline work as a separate draft.

### Permissions, discussions and personal undo

- **Permissions.** [Session and board access](apps/sync/src/access.ts) resolve the user and current role. The writer orders role changes with edits and updates the affected sockets. An editor who becomes a viewer keeps the read stream but loses permission to edit.
- **Comments.** The writer checks that an object is visible before creating a thread. The [discussion service](packages/database/src/discussion.ts) stores replies, mentions and notifications outside the CRDT. Removing a shape preserves the conversation.
- **Undo.** The initiating client tracks its own gestures. Undoing a move restores the position while preserving a collaborator's text edit. Undo of a generated diagram uses the shared record below.

## AI actions and shared undo

Consider a diagram request. An editor submits a prompt and gets a job ID. The board stays editable while the job runs.

1. The writer captures the inputs. A [PostgreSQL queue](packages/database/src/ai-queue.ts) holds the job. A PostgreSQL notification wakes a worker. The database row survives a missed notification.
2. The [worker](apps/worker/src/jobs.ts) claims the job under a time-limited lease, checks access and calls [Groq](apps/worker/src/groq.ts). The [shared validator](packages/shared/src/ai.ts) checks the graph, including connector endpoints. The model supplies data. The server creates the board objects.
3. The [delivery listener](apps/sync/src/ai-delivery.ts) sends the result through the board writer. It rechecks permission, generation and relevant inputs. One [database transaction](packages/database/src/updates.ts) stores the grouped change, its undo data and the completion record. Everyone receives the result through the ordinary sync path.
4. An editor on another browser can choose **Undo AI action** after a reload. The writer checks for conflicting edits before applying the inverse. For example, if someone changed a generated label, undo refuses to erase their edit. Personal undo uses a separate [client history](apps/web/src/board/history.ts).

## Trade-offs

| Choice | Benefit | Cost and limit |
| --- | --- | --- |
| One sync writer per board | REST and socket writes, permission changes and restores have a common order. | This deployment uses one app replica. Scaling across servers would require routing each board to an active writer and sharing presence. |
| Yjs with server validation | Concurrent text changes can merge and the server can reject invalid updates before publication. | Staging a document copy adds CPU and memory cost. Reconnection sends full board state, which costs more on large boards. |
| PostgreSQL for history and jobs | An AI action and its reversal record commit together. The release runs without a separate queue service. | Long-lived database connections and job traffic share resources with interactive edits. A slow model can delay other jobs. |
| Render only visible objects | Panning can skip most offscreen HTML elements while keeping connectors visible. | The browser still holds the full document. Zooming out to fit every object increases rendering work. |
| IndexedDB for pending edits | A disconnected user can keep editing existing objects in the same tab. | Creating objects needs a connection. A restore or permission change can require manual draft recovery. |

## How to check these decisions

- [Collaboration tests](tests/evaluation.integration.ts) compare concurrent clients and REST reads. [History tests](tests/history.integration.ts) reconnect offline tabs in both orders and exercise restore.
- [AI tests](tests/ai.integration.ts) exercise shared reversal, retries and stale inputs. [Performance tests](tests/performance.integration.ts) measure load and pan separately. The public 2,000-object benchmark remains open.
- [API contract](docs/API.md) · [Storage and recovery](docs/DATABASE.md) · [CRDT and undo](docs/CRDT.md) · [AI design](docs/AI.md) · [Deployment](docs/DEPLOYMENT.md) · [Walkthrough](docs/WALKTHROUGH.md)

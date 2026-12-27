# Proposed system architecture

The [brief](REQUIREMENTS.md) defines the required capabilities. This is a design to test. The [two-service image](DEPLOYMENT.md#railway-package) runs on local Docker. Hosted checks are pending.

The [Phase 3 demo](../README.md#try-the-shared-board) runs one board locally. Vite forwards HTTP requests to the API and WebSocket connections to sync. The API forwards demo commands to the [same writer](../apps/sync/src/writer.ts) used by connected editors. The worker is outside this edit path. The broader boundaries below describe the target system.

## Boundaries

Phase 4 adds an account mode. The API creates one private workspace and board during registration. The [sync access check](../apps/sync/src/access.ts) verifies the session and membership before loading a board. Concurrent first joins share one writer per board in the sync process. The local demo runs separately and can only open its fixture board.

Phase 5 adds a [dashboard](../apps/web/src/workspaces/dashboard.tsx). The API handles workspace creation, board lists and invitation acceptance in session-checked transactions. It forwards member role changes to the same sync process as board edits. The writer orders permission changes with joins and edits, then sends a fresh state to every connected session of the affected member. This assumes one active writer per board.

In Phase 10 the API forwards thread creation to the [board writer](../apps/sync/src/writer.ts). The writer checks the actual visible object before saving its ID and coordinates. The API serves replies, current-member mention suggestions and the inbox through [transactional discussion storage](../packages/database/src/discussion.ts). Both paths use the same posting rules. Commenting never appends a canvas update. A five-second browser refresh makes new pins, replies and mentions visible to other participants.

```text
Browser ── HTTPS ── API ─────────────── PostgreSQL (access, comments, jobs)
   │                 │                         ▲
   │                 ├── Postgres queue ── AI worker ── model provider
   │                 │                     │
   └── WebSocket ── board sync service ◀────┘
                     ▲          │
                     │          └── PostgreSQL (updates, snapshots, versions)
               API board calls
```

| Component | Ownership |
| --- | --- |
| Web | Canvas rendering, gestures, local document, offline cache and pending edits. Show save status and transient presence. |
| API | Accounts, workspaces, memberships, share links, comments, notifications, evaluation sessions and job requests. Forward object reads and writes to the live board service. |
| Sync | Maintain the active Yjs document per board, validate access, merge edits, persist accepted changes and broadcast. Own restore and shared AI undo. |
| Worker | Fetch an authorized input snapshot, run a model job, validate its output and send a single operation to sync. Report progress through the job record. |
| PostgreSQL | Durable metadata, change log, snapshots, version references and AI operation records. |
| Queue | PostgreSQL job rows hold attempts, deferred retries, expiring leases and validated outputs. Transactional notifications wake consumers. |

## One board, one commit path

1. The API resolves membership or a share grant. Sync authenticates socket connections and checks current access on writes. Only board content belongs in client-writable CRDT data. Roles, AI undo records and version metadata remain server-owned.
2. Start with one writer per board. Load the latest snapshot and replay the ordered tail before accepting requests. Serialize browser updates and server commands in that writer. Reject malformed changes before mutating the live document.
3. Stage the edit against the current board, append its update and operation ID durably, then publish to the live document, acknowledge and broadcast. After a crash, replay committed entries before serving reads. Deduplicate retries by operation ID.
4. On reconnect, recheck access and exchange missing updates. Keep rejected local changes distinguishable from saved work. A restore changes the board generation so old offline edits cannot silently overwrite the restored state.
5. Treat cursors and names as transient presence. Bind identity to the authenticated user. Persist comments separately against stable object IDs.

## Canvas rendering at scale

The [canvas](../apps/web/src/board/canvas.tsx) keeps the full replica on the client. Its [paint window](../apps/web/src/board/geometry.ts) converts the workspace dimensions and camera translation to board coordinates with a constant screen margin. Geometry uses projected positions during a drag. A crossing connector can be visible when neither endpoint is mounted. Selected objects retain their DOM nodes so editing and keyboard movement survive a pan. Selection, fit, stack order and group membership use all objects. At overview zoom every visible object is rendered. See the [opening and panning protocol](TESTING.md#measurement-protocol).

## AI and undo

The sync service captures the relevant inputs and returns a durable job ID. The [worker](../apps/worker/src/jobs.ts) listens for committed work, claims a database lease and runs Groq outside the board writer. The [delivery listener](../apps/sync/src/ai-delivery.ts) submits validated results to the active writer. The worker validates proposed changes and the writer rechecks permissions and affected fields. If inputs changed incompatibly, ask for a rerun. Commit one grouped edit and a durable inverse record. Authorized editors can invoke shared undo even after reconnect. Keep individual local undo separate. See [collaboration design](CRDT.md).

## Failure cases to prove first

- Simultaneous REST and socket edits survive reconnect, compaction and process restart.
- Revoking edit access blocks an open socket and queued writes. A viewer can observe a shared undo without gaining write access.
- Retrying a completed job cannot create a second diagram.
- Measure cold board opening and interactive panning separately at 2,000 objects. Profile snapshot decoding, network transfer and rendering before choosing optimizations.

For the two-instance bonus, route writes to one fenced owner per board and use Redis Pub/Sub for notifications between gateways. A stale owner must fail its database write. Recover gaps from the log. Test failover before claiming the bonus.

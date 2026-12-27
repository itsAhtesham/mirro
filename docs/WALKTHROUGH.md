# Preparing for the 20-minute AI walkthrough

The walkthrough counts for 50% of the final assessment. The three questions come from S3. Use the code paths below and the [local acceptance record](../PROGRESS.md#phase-14-local-verification). Rehearse on disposable boards so you can restore and undo freely.

Use the [Railway verification](../PROGRESS.md#railway-verification) for the hosted demo. Show a second editor undoing an AI result and compare the restored board in both windows.

Start with the [root diagram](../ARCHITECTURE.md#system-diagram). Trace a sticky edit from the browser to durable storage and back to another browser. Review the [AI usage log](../README.md#ai-usage-log) and explain why validation and permissions matter for each generated edit.

## Current code to explain

Start with the root `package.json`. The development script builds shared packages before launching the app and package watchers. Each Node service separates its Fastify factory in `src/app.ts` from socket binding in `src/main.ts`. This allows [health tests](../tests/services.test.ts) to exercise the routes without opening ports. After showing process health, verify a shared edit and a completed job to demonstrate that sync and inference also work.

Trace [appendBoardUpdate](../packages/database/src/updates.ts) with two writers that both read revision 1. PostgreSQL locks the board and membership rows. The winner commits sequence 2 and updates the head in the same transaction. The waiting writer sees head 2 and must restage its edit. The [storage test](../packages/database/test/storage.ts) verifies this ordering. Merging the edits themselves belongs to the CRDT layer.

For a role change, show the [revocation test](../packages/database/test/revocation.ts). When the downgrade holds the membership lock first, the waiting writer reads the committed viewer role and returns `BOARD_EDIT_DENIED`. When the authorized append holds the lock first, its edit commits before the downgrade. Later edits fail. The test observes PostgreSQL lock waits in both directions.

For [Phase 3](CRDT.md#phase-3-prototype), follow a drag from the [sticky handle](../apps/web/src/board/sticky.tsx) to the [client queue](../apps/web/src/board/client.ts) and [board writer](../apps/sync/src/writer.ts). The browser shows its own change immediately. Other browsers receive it once PostgreSQL commits. A server restart rebuilds both the board and the receipts that keep retries from advancing the head twice.

Run the [browser test](../tests/board.integration.ts). Explain why the offline suffix and online prefix both survive in `New Design brief`, while conflicting assignments to `x` produce a single value. Show the stale writer rejection and point out the cost of copying the document for every edit.

For Phase 3.1, put the caret before `release` in `Plan release`. Append ` today` from another window and type `the ` at the original caret. Explain how Yjs relative positions preserve the intended result, `Plan the release today`. Then show [Retry note](../apps/web/src/board/requests.ts). Even if the browser received the broadcast before the HTTP response was lost, it resends the same key and the same original coordinates.

For Phase 4, follow [registration](../apps/api/src/auth/routes.ts) into [account storage](../packages/database/src/accounts.ts). Explain why Argon2id protects passwords and why the database can look up a random session token by digest. Demonstrate [logout during a blocked write](../packages/database/test/sessions.ts). The request passed the initial check before waiting for the board. The transaction checks the session again after it acquires the lock. Show how the same rule applies to an [already connected socket](../apps/sync/test/auth-socket.ts).

For Phase 4.1, show how [the board client](../apps/web/src/board/client.ts) handles HTTP 401 and socket expiry in one place. Stop sync, edit a sticky and cancel sign-out. The draft stays visible. Confirm sign-out and show that the API can still revoke the session. A failed request keeps the draft available for retry.

For Phase 5, show a board invitation and the [transaction that consumes it](../packages/database/src/sharing.ts). Open a second board in that workspace and show that only the first appears for the guest. Change editor to viewer with both accounts connected. The [writer](../apps/sync/src/writer.ts) commits the role change before sending the viewer a new state. The [four-account test](../tests/workspaces.integration.ts) checks both transports and recovers an offline draft without publishing it.

For Phase 6, open the same board in two tabs. Zoom one tab to 200% and drag 60 pixels. The [canvas](../apps/web/src/board/canvas.tsx) divides that distance by the starting scale. The [geometry functions](../apps/web/src/board/geometry.ts) produce a 30-unit movement. During a resize the opposite corner stays fixed because the centre shifts by half the actual size change. Escape discards the preview. On release each changed note sends one patch through the existing Yjs writer. Group moves send one update per note, so other tabs can see individual updates arrive. Pan, selection and cycling overlapping notes stay in the tab.

For Phase 7, draw a frame around a rectangle and connect the rectangle to an ellipse outside it. The [drawing rules](../apps/web/src/board/tools.ts) collect fully enclosed objects once at pointer-down. The [board](../packages/crdt/src/board.ts) validates the group before one transaction. The [line projection](../packages/crdt/src/drawing.ts) follows the new positions without storing a second copy of the endpoints. Use the [two-editor test](../tests/drawing.integration.ts) to show a label typed offline arriving after the move. Undo the movement and show that the label stays. Explain how [personal history](../apps/web/src/board/history.ts) distinguishes an edit made here from a remote update. Creation undo hides the shared object, so redo can recover its ID and text.

For Phase 8, open two independent contexts and move the pointer while the second tab zooms. Show the [socket join](../apps/sync/src/sockets.ts) and [room](../apps/sync/src/presence.ts) to explain why a message cannot choose its own display name. Close a tab and follow the leave event. Contrast this with a PATCH that passes [authorization](../apps/sync/src/access.ts) and commits through the board writer. Use [the convergence assertions](../tests/evaluation.integration.ts) to explain why an HTTP success alone cannot prove all browsers saw the edit.

For Phase 9, edit opposite ends of a note in two offline tabs, wait for local saving and reload both. Show the [replica and queue](../apps/web/src/board/offline.ts) in IndexedDB. Reconnect and point to the operation receipt that makes a lost acknowledgement safe to retry. Follow [replay](../packages/database/src/replay.ts) from the checkpoint through each later update. Save a version, edit again and restore it as the owner. Preview **Before restore** and reconnect an offline editor to show the separate draft.

For Phase 10, use an owner and a commenter. Open **Comments**, pin a thread to a note, reply and select the owner from the @ picker. Show the [writer’s anchor check](../apps/sync/src/writer.ts) and [permission and delivery transaction](../packages/database/src/discussion.ts). Explain how a UUID retry yields one notification, even when two copies arrive together. Move the note as owner and follow the mention from the dashboard. Restore an earlier canvas and demonstrate the detached conversation in **All threads**. Use the [access regression](../tests/discussion.integration.ts) to show how removing a member changes what they can read.

For Phase 12, open the [2,000-object test](../tests/performance.integration.ts) and [canvas](../apps/web/src/board/canvas.tsx). The 1,440 × 900 test mounted 48 board objects at the initial zoom. Click Fit and show all 2,000. Explain how projecting connectors before filtering preserves a line that crosses the viewport when its two ends are offscreen. Compare opening and panning timings separately.

For Phase 14, explain how the [worker](../apps/worker/src/jobs.ts) handles an invalid diagram. A JSON response can have the right fields yet refer to a nonexistent node. The first invalid diagram returns to the queue. The next claim checks the original session, current board grant and generation. Show the [regression](../tests/ai.integration.ts) where two invalid diagrams leave the board head unchanged. A viewer can observe progress and an editor can undo a clean result after reconnect.

For the two-service package, show the [database queue](../packages/database/src/ai.ts) and the [listener](../packages/database/src/ai-queue.ts). Run the [offline consumer scenario](../tests/ai.integration.ts) and inspect the queued state before restarting the worker. Explain why its job row survives a missed notification and how the startup scan claims it. A notification carries no source text. The request still runs in the background. The sync service owns the final canvas transaction. Show the [Railway package](DEPLOYMENT.md#railway-package) and explain the limits of a single writer.

## Suggested rehearsal

| Minutes | Demonstration |
| --- | --- |
| 0–2 | Explain the product and trace a board open through the web client, API, sync server and storage. |
| 2–5 | Show two roles. Try a denied write and explain where the server enforces access. |
| 5–10 | Edit the same sticky in two browsers, disconnect one, reconnect and compare the result with a REST read. |
| 10–13 | Show a saved version, later edits, snapshot replay and a restore. |
| 13–17 | Run clustering, diagram generation and summary. Show job progress and undo from another editor. |
| 17–20 | Review measured performance, concurrency evidence, failure cases and remaining limits. |

## How does the CRDT resolve a conflict?

Use a specific sticky note. Alice moves it while Bob edits its text offline. Explain how the shared map separates geometry from collaborative text and how reconnect exchanges missing changes. Show that both edits survive. Then demonstrate a same-field conflict and explain why convergence on one value is different from preserving two independent changes. Trace a REST PATCH through the same writer.

## How are snapshots and updates stored?

Trace [compaction](../packages/database/src/versions.ts) through update 64. In the [recovery test](../apps/sync/test/recovery.ts), corrupt that checkpoint and show how [replay](../packages/database/src/replay.ts) verifies the checksum at 32 and requires all 38 later updates through 70. Race compaction through 68 with update 71. On the database restored from the archive, show the intact 68 checkpoint and the three remaining updates. Retry the creation and explain why the receipt prevents a duplicate. Then show how a named version restore advances the generation and protects pending drafts.

## How does an AI edit stay undoable for everyone?

Use a disposable board and three profiles. Group six of eight stickies, draw a URL shortener diagram and summarize a decision with an explicit next step. For each result, reload the second editor, open **AI facilitator → Shared actions** and choose **Undo AI action**. Let the viewer observe both changes. Repeat the diagram, change a generated label and show how the server protects the edit.

Follow the [job](../apps/worker/src/jobs.ts) through the Groq call and validation. The [writer](../apps/sync/src/writer.ts) checks current permissions and the original inputs. The [transaction](../packages/database/src/updates.ts) stores one Yjs change and its inverse with the completion receipt. Explain how a restarted worker finds an existing completion and how another editor can reverse the action with an empty personal undo stack. See the [test procedure](TESTING.md#ai-facilitator).

## Evidence to bring

- Code locations for permission checks, document shape, update commit, snapshot compaction, restore and AI undo.
- Results for six simultaneous browsers, 10+ editors and a cold 2,000-object load.
- A failed job or denied write with its recovery path. Keep credentials out of recordings.
- A concise explanation of each dependency and any code generated with AI. Review gaps against the [brief](REQUIREMENTS.md).

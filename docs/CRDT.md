# Collaboration and undo design

The brief requires conflict-free realtime editing, offline merge, per-user undo and shared undoable AI changes. The local implementation covers drawing, personal undo, offline reload and generation changes. Phase 11 adds shared AI undo.

## Phase 3 prototype

The [shared board](../packages/crdt/src/board.ts) maps UUIDs to nested Yjs maps. A drag commits geometry on release. Text edits preserve the common prefix and suffix, then change the middle of a shared `Y.Text`. The [unit tests](../packages/crdt/test/board.test.ts) cover concurrent insertions, same-field conflicts and Unicode.

We chose a small [ws adapter](../apps/sync/src/sockets.ts) so the [writer](../apps/sync/src/writer.ts) controls when each update becomes visible. Hocuspocus remains untested. REST and socket operations share a queue for the board.

1. Check the actor's role, generation for socket edits and any previous receipt. Create notes through REST. Socket edits may change existing notes.
2. Apply the proposed change to a copy. Reject incomplete updates, foreign roots, replaced objects or text, formatting and invalid field values.
3. Append the update in PostgreSQL with the expected head, generation and writer fence. The transaction rechecks membership. Only after commit does the writer replace the live document, broadcast to current members and acknowledge the sender.
4. On reconnect the [browser](../apps/web/src/board/client.ts) merges the full server state and resends unacknowledged edits in order. Temporary failures trigger retries after 0.5, 1, 2, 4, 8 and then 10 seconds. Permission denial or a changed generation stops replay. Copy a rejected draft before discarding it.

## Phase 9 offline recovery

The [client](../apps/web/src/board/client.ts) stores a Yjs snapshot, role, generation, draft and ordered pending operation IDs and frames together in [IndexedDB](../apps/web/src/board/offline.ts). The key includes the account, board, tab and generation. A per-tab session storage marker allows a same-tab reload during a network outage. Credentials stay out of these records. The [service worker](../apps/web/offline.ts) caches the application shell. API responses bypass that cache. The disposable demo uses a role scope. Evaluation tokens stay in memory and evaluation boards skip offline storage.

An offline reload opens a local replica. Reconnection checks the active account and board access before replay. A server state with a new generation or lost edit rights replaces the optimistic document and clears its history. The browser separates affected objects into a recoverable draft before clearing the queue. Restoring a version starts a fresh Yjs document, even if its object IDs and text resemble the previous one. The browser can edit existing objects offline. Creation uses the online REST route.

## Phase 3.1 editing rules

The local demo limits direct input to 4,096 UTF-16 code units. This is a project choice. Two people can start at 4,095 and independently add one unit each. The [board](../packages/crdt/src/board.ts) preserves all 4,097 units. A socket edit may insert up to 4,096 units. The editor allows an over-limit note to shrink gradually while other notes remain editable. There is no hard length cap on merged state.

The focused [textarea](../apps/web/src/board/sticky.tsx) records both selection endpoints as Yjs relative positions immediately before a remote update. React restores them against the updated text before painting. No cursor data enters the board log.

## Phase 5 live roles

The socket state frame carries the current role. A downgrade to commenter or viewer keeps the read subscription. If a new state arrives with pending edits and no write access, the [client](../apps/web/src/board/client.ts) retains a copy of the affected notes for text recovery, clears the send queue and opens the committed snapshot in a fresh Yjs document. Merging the snapshot directly into the optimistic replica would leave rejected local edits visible. IndexedDB retains the draft across reloads in the same tab. The server independently checks every write.

## Phase 7 geometry

A frame groups objects by full containment at the beginning of a move. A set of IDs prevents a selected child from moving twice. A [connector](../packages/crdt/src/drawing.ts) stores both endpoint IDs. The reader and the preview compute the line from the current shape outlines. Moving either end only writes the affected shape. The server rejects socket changes to type, endpoint IDs and shared text identity.

## Phase 8 presence

The [socket](../apps/sync/src/sockets.ts) subscribes to [presence](../apps/sync/src/presence.ts) after the writer authorizes the board and sends state. A random connection ID distinguishes tabs sharing a credential. The room uses the authorized writer as its key, so a new board generation starts separately. The browser sends board coordinates, and each receiver uses its own camera to position the label. The client keeps the latest motion for a 50 ms tick. Null clears the pointer immediately. Close, heartbeat failure and expiry remove the connection. Cursor messages never reach Yjs, PostgreSQL, offline replay or personal history. Multi-writer relay remains separate work.

## Document shape

Use one Yjs document per board generation. Each object is a nested map under a stable, unique ID. Store `type`, `x`, `y`, `w`, `h` and `text`. Add style, frame membership, stacking order and optional endpoint IDs for connectors. Use shared text for character edits. Store geometry in board coordinates. Keep selection, viewport and undo stacks local. Send cursor coordinates and authenticated names as transient presence.

## Conflict examples to test

| Concurrent operations | Expected result |
| --- | --- |
| Alice moves a sticky while Bob edits its text offline | Both changes survive because geometry and text use independent shared fields. |
| Two users assign different values to the same scalar | Replicas converge on one deterministic value. A single field cannot display both. Avoid promising wall-clock last-write order. |
| Two users insert text at the same position | Both insertions converge in a consistent order. Use character operations during typing. |
| Delete races with a move | A nested change must not recreate a deleted object. Hide dangling endpoints and retain detached discussions. |
| REST PATCH changes width during a socket text edit | Apply only supplied fields in the board writer. The text survives. |

Store related drag changes in one transaction. Test concurrent moves for unexpected mixed coordinates. If necessary, use an atomic position value internally while preserving the HTTP field contract.

## Join and reconnect

1. Authenticate, load the server generation and check access before opening a local cache keyed by user, board and generation.
2. Compare state vectors to find missing updates. On an ordinary reconnect, merge server and pending local changes from the same generation. Keep a pending marker until durable acknowledgement.
3. Validate inbound changes in isolation before committing to the live document. Allow only the board schema and reject unauthorized or invalid updates. Test incomplete or out-of-order changes in the prototype. Keep permissions and audit data outside the document.
4. On revoked access or a changed generation, stop automatic replay and preserve unsent edits separately. Reload authorized state. Offer recovery only to an authorized user.
5. After a server restart, reconstruct from a snapshot plus incremental updates as described in [storage](DATABASE.md).

## Two undo paths

**Personal edits · Phase 7.** The [local history](../apps/web/src/board/history.ts) uses one Yjs UndoManager per editing replica. Its tracked origin is a local symbol. A pointer release validates the whole patch set and writes it in a single transaction. A remote socket update, replay or REST patch enters via a different origin. The browser still sends each reversal through the normal authorized socket path. History lasts for this open board and resets on loss of edit permission.

Creation originates on the server. The creating client recognizes its own request ID when the object appears in the Yjs stream. The HTTP confirmation can arrive on either side of the broadcast. Creation undo sets a visibility field so redo retains the same ID and merged text. The board hides linked connectors while an endpoint is hidden. The shared map and text keep their identity throughout.

Yjs can skip fields overwritten by a peer and search older transactions for a usable inverse. Only one Yjs step is available to each reversal because server-created objects can sit between edits. The local history skips an overwritten step, then checks whether the next action is a creation or an edit. See the [undo ordering regression](../tests/board-client.test.ts).

**AI actions · Phase 11.** Each [server batch](../packages/crdt/src/board.ts) runs on a disposable replica and captures a single Yjs transaction. The [writer](../apps/sync/src/writer.ts) keys that append by the job ID and stores its inverse in the same database transaction. Receiving a remote update leaves the personal undo manager alone. A [shared inverse](../apps/sync/src/ai-layout.ts) can be requested after reconnect by any current editor or owner.

For clustering, compare the resulting positions and restore only x and y. A later wording correction remains in the original shared text. For generated objects, compare all visible fields, including connector references. Refuse reversal if a peer edited a generated object, moved a grouped note or attached a new connector to a generated object. Return a 409 conflict so the collaborator can examine the board. Clean undo hides generated objects, retaining their Yjs identities and any discussion history. A durable reversal timestamp is committed with the inverse edit. State from a different restored generation cannot be reversed.


## Proof before scale

Use two independent clients and one REST caller first. Compare normalized object lists after each conflict, a network partition, compaction and a restart. Confirm an editor who joins after AI completion can reverse the action. Then repeat with six browsers and 10+ simultaneous editors. Record convergence and latency separately.

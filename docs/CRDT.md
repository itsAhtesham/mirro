# Collaboration and undo design

The brief requires conflict-free realtime editing, offline merge, per-user undo and shared undoable AI changes. The local prototype covers drawing, personal undo and reconnect. Persistent offline storage and shared AI undo remain proposals.

## Phase 3 prototype

The [shared board](../packages/crdt/src/board.ts) maps UUIDs to nested Yjs maps. A drag commits geometry on release. Text edits preserve the common prefix and suffix, then change the middle of a shared `Y.Text`. The [unit tests](../packages/crdt/test/board.test.ts) cover concurrent insertions, same-field conflicts and Unicode.

We chose a small [ws adapter](../apps/sync/src/sockets.ts) so the [writer](../apps/sync/src/writer.ts) controls when each update becomes visible. Hocuspocus remains untested. REST and socket operations share a queue for the board.

1. Check the actor's role, generation for socket edits and any previous receipt. Create notes through REST. Socket edits may change existing notes.
2. Apply the proposed change to a copy. Reject incomplete updates, foreign roots, replaced objects or text, formatting and invalid field values.
3. Append the update in PostgreSQL with the expected head, generation and writer fence. The transaction rechecks membership. Only after commit does the writer replace the live document, broadcast to current members and acknowledge the sender.
4. On reconnect the [browser](../apps/web/src/board/client.ts) merges the full server state and resends unacknowledged edits in order. Temporary failures trigger retries after 0.5, 1, 2, 4, 8 and then 10 seconds. Permission denial or a changed generation stops replay. Copy unsaved text before leaving the tab.

Copying the document on every edit and replaying the entire log at startup keeps the validation boundary easy to inspect. Measure both costs before scaling. The sections below describe the proposed extension to more tools, persistent caches, snapshots and undo.

## Phase 3.1 editing rules

The local demo limits direct input to 4,096 UTF-16 code units. This is a project choice. Two people can start at 4,095 and independently add one unit each. The [board](../packages/crdt/src/board.ts) preserves all 4,097 units. A socket edit may insert up to 4,096 units. The editor allows an over-limit note to shrink gradually while other notes remain editable. There is no hard length cap on merged state.

The focused [textarea](../apps/web/src/board/sticky.tsx) records both selection endpoints as Yjs relative positions immediately before a remote update. React restores them against the updated text before painting. No cursor data enters the board log.

## Phase 5 live roles

The socket state frame carries the current role. A downgrade to commenter or viewer keeps the read subscription. If a new state arrives with pending edits and no write access, the [client](../apps/web/src/board/client.ts) retains a copy of the affected notes for text recovery, clears the send queue and opens the committed snapshot in a fresh Yjs document. Merging the snapshot directly into the optimistic replica would leave rejected local edits visible. The recovery text is available only in that tab. The server independently checks every write.

## Phase 7 geometry

A frame groups objects by full containment at the beginning of a move. A set of IDs prevents a selected child from moving twice. A [connector](../packages/crdt/src/drawing.ts) stores both endpoint IDs. The reader and the preview compute the line from the current shape outlines. Moving either end only writes the affected shape. The server rejects socket changes to type, endpoint IDs and shared text identity.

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

**AI actions.** The writer applies one transaction per result and saves a shared action ID, affected IDs, prior values and resulting values. Expose “Undo AI action” to every current owner or editor. Commenters and viewers observe the result. This permission interpretation preserves read-only roles.

On undo, serialize the operation, verify the generation and compare affected content with the recorded result. Remove unchanged generated objects and restore changed fields to their previous values. Preserve unrelated edits. If later edits or new dependencies make reversal unsafe, show the conflict and offer a review of affected objects before a new compensating edit. Never silently erase a collaborator's work. Mark the action reversed atomically so concurrent undo requests apply once.

## Proof before scale

Use two independent clients and one REST caller first. Compare normalized object lists after each conflict, a network partition, compaction and a restart. Confirm an editor who joins after AI completion can reverse the action. Then repeat with six browsers and 10+ simultaneous editors. Record convergence and latency separately.

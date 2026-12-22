# Collaboration and undo design

The brief requires conflict-free realtime editing, offline merge, per-user undo and shared undoable AI changes. This proposal needs a multi-client prototype.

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

**Personal edits.** Track locally initiated user transactions with a Yjs UndoManager scoped to the board. Separate gestures at pointer release and text editing boundaries. Exclude remote, hydration, REST and AI origins. Test that Alice undoing a move leaves Bob's text intact. Reset local history when switching generations.

**AI actions.** The writer applies one transaction per result and saves a shared action ID, affected IDs, prior values and resulting values. Expose “Undo AI action” to every current owner or editor. Commenters and viewers observe the result. This permission interpretation preserves read-only roles.

On undo, serialize the operation, verify the generation and compare affected content with the recorded result. Remove unchanged generated objects and restore changed fields to their previous values. Preserve unrelated edits. If later edits or new dependencies make reversal unsafe, show the conflict and offer a review of affected objects before a new compensating edit. Never silently erase a collaborator's work. Mark the action reversed atomically so concurrent undo requests apply once.

## Proof before scale

Use two independent clients and one REST caller first. Compare normalized object lists after each conflict, a network partition, compaction and a restart. Confirm an editor who joins after AI completion can reverse the action. Then repeat with six browsers and 10+ simultaneous editors. Record convergence and latency separately.

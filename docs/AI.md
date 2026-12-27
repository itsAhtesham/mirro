# AI facilitator · Phase 11

Owners and editors can run three actions while editing continues. The browser shows job stages, the requesting editor can cancel or retry, and any current editor or owner can undo a completed result. Open **AI facilitator → Shared actions** to inspect the history after a reload. See the [local setup](../README.md#ai-facilitator) and [smoke checks](TESTING.md#ai-facilitator).

## Model inputs and editable results

The [Groq adapter](../apps/worker/src/groq.ts) defaults to `openai/gpt-oss-20b` and calls the fixed chat completion endpoint with a strict JSON schema. The pinned competition contract specifies the outcomes. The bounds, model and deterministic layout are implementation decisions.

| Action | Sent by the worker | Constructed by sync |
| --- | --- | --- |
| Group stickies | Numbered text from 2–32 selected nonempty stickies. | Partition labels become editable frames. Move each selected sticky once, keeping IDs and shared text. Unselected notes keep their previous values. |
| Draw diagram | The user’s architecture prompt, up to 1,200 UTF-16 units. | Up to 16 labelled rectangles and ellipses with up to 30 editable connectors. Numeric endpoints resolve to new UUIDs. Projections follow their nodes as they move. |
| Summarize board | Numbered visible board text, including decisions and next steps. | A named frame, editable text and one sticky per verified action quote. The [summary reducer](../apps/worker/src/generate.ts) splits larger boards into bounded chunks and remaps citations to the original indices. |

The worker sends plain text and numeric indices. Board IDs, user IDs, coordinates, session credentials, presence and comment threads stay out of the model input. The provider receives the submitted prompt or relevant board text. Use synthetic content for checks. The adapter never prints authorization headers, source text or model responses. The request instructs the model to treat embedded commands as untrusted. It receives no tools or database access.

[Output validation](../packages/shared/src/ai.ts) enforces exact shapes and limits, a complete partition of the selected indices, valid distinct directed edges and exact board quotations for action items. The model supplies a prose summary. Review that prose for accuracy. Validation can establish a quote’s source but cannot prove the model understood a decision. The [layout](../apps/sync/src/ai-layout.ts) assigns object IDs and places content to the right of the current board bounds. Oversized groups, out-of-bounds positions or updates beyond the payload budget fail before publication.

## Job lifecycle

1. The sync writer checks the actor, captures relevant inputs and computes a fingerprint. The [durable outbox](../packages/database/src/ai.ts) records the request, generation and input head. The board accepts up to four active requests. A UUID retry returns the existing job for the same actor and request.
2. The [worker](../apps/worker/src/jobs.ts) listens on `ai_generate`. [The database](../packages/database/src/ai.ts) commits each insertion or retry and its empty notification in one transaction. One worker handles one inference at a time. The earliest retry or expired lease determines the next timed wake. With an empty queue, the worker waits for a notification. A 120-second PostgreSQL lease guards updates by this consumer. A stale delivery cannot publish a replacement output. The worker verifies account, board role and generation, calls Groq, validates the response and persists an applying result. The provider call runs outside the board queue. Chrome polls more frequently while the panel is open.
3. The [delivery loop](../apps/sync/src/ai-delivery.ts) listens on `ai_apply` for validated results. It calls the same writer registry as HTTP and WebSocket clients. The writer checks the grant, original session, generation and affected inputs. A stale note or restored board requires a new job. A diagram uses the newest bounds. Summary generation depends on visible source text. Clustering also checks selected geometry.
4. The writer validates the output again, creates one update on a disposable replica and validates the complete canvas. The [append transaction](../packages/database/src/updates.ts) atomically consumes the applying state, records the inverse, stores the Yjs update and receipt and advances the board head. Connected members receive the committed change. A replay after an interrupted delivery finds the durable completion.
5. An authorized editor can issue [shared undo](CRDT.md#two-undo-paths) after reconnect. A single inverse hides generated objects and restores only the previous coordinates of grouped notes. Other text and independent changes survive. Changed generated content, moved grouped notes or newly attached connectors return a conflict. The original generation fences all actions after restore.

The [listener](../packages/database/src/ai-queue.ts) subscribes before scanning on startup and after any reconnect. Notifications carry no user data. They can merge or disappear while disconnected. The job row survives either event. A signal during a scan requests another pass. A connection failure triggers a reconnect delay. Only unfinished work schedules a delivery retry. Use a direct PostgreSQL session for `LISTEN`. Transaction pooling cannot preserve these subscriptions.

## Failure handling

The [provider adapter](../apps/worker/src/groq.ts) bounds network requests to 30 seconds. It retries transient failures through the worker up to three attempts with backoff and a longer pause after rate limiting. If the first diagram response fails parsing or graph validation, the worker requeues the job once. A fresh claim checks access and board generation again. A second invalid result fails the job before any canvas edit. This retry can consume another provider call. An editor can retry their own failed job. Cancelling clears the current lease so a late response cannot write. A provider call that was already sent may still count against the provider quota. If the worker dies while generating, another delivery can reclaim the expired lease. A crash during a provider call can cost another inference. The database transaction guarantees one committed canvas result.

Inputs and successful inverse data remain in PostgreSQL. Keep access to storage restricted. Live deployment verification is pending.

For bonus critique, attach comments to referenced objects after validating access and IDs. For voice input, request microphone access on demand, show an editable transcript and create a sticky on confirmation. Test denied microphone access. Neither bonus replaces an M6 feature.

# AI facilitator design

M6 requires three asynchronous features with visible progress. Each result must become an editable CRDT change, synchronize to everyone and support undo.

| Feature | Input and output | Acceptance example |
| --- | --- | --- |
| M6a · Cluster | Send selected sticky IDs and text. Return labelled groups of IDs. Lay out the original notes in labelled frames. | Select six of eight notes. Every selected ID appears once. The other two notes stay in place. Undo restores the original positions and frame membership. |
| M6b · Diagram | Send a prompt. Return nodes with labels and typed edges. Lay out editable shapes and connectors in a free area. | Request a URL shortener architecture. Move a node, edit a label and check that attached edges follow on another client. Test clean undo separately. |
| M6c · Summary | Send board content with object references. Return a summary and action items. Insert them as editable text and stickies in a frame. | Verify a decision and a stated next step appear. Do not invent owners or deadlines. Undo removes the generated frame and content. |

## Job lifecycle

1. Authorize an owner or editor, validate input and capture the board generation, relevant revision, selected IDs and input content. Persist a job and enqueue it via the outbox. Return its ID immediately.
2. Show queued, reading, generating, validating, applying and completed stages. Include failed, stale and cancelled states. Report real stages without fabricated percentages.
3. Treat board text as untrusted data. Send only necessary content to the configured provider. Keep credentials server-side. For large summaries, process bounded chunks and combine results with source IDs.
4. Validate structured output. Reject unknown IDs, duplicate group members, dangling edges, unsupported shapes, unbounded sizes and non-finite geometry. Generate stable object IDs on the server. Keep layout deterministic and model output free of executable commands.
5. Recheck current permissions, generation and affected inputs before applying. Keep unrelated edits. If required inputs changed, mark the job stale and offer regeneration.
6. Submit one grouped edit through the board writer with the job ID as a retry key. Commit the update and inverse information together. Notify connected clients and expose shared undo. See [CRDT design](CRDT.md).

## Failure and bonus cases

Retry transient provider failures with bounded backoff. Handle a timeout, malformed output, a worker crash after commit and duplicate job delivery without partial shapes or duplicate diagrams. Test each feature with deterministic fixtures and a real provider on the live link.

For bonus critique, attach comments to referenced objects after validating access and IDs. For voice input, request microphone access on demand, show an editable transcript and create a sticky on confirmation. Test denied microphone access. Neither bonus replaces an M6 feature.

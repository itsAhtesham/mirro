# Verification plan

`pnpm test` covers the preview, health endpoints, configuration, storage helpers and Yjs model. With `pnpm dev` running, use `pnpm smoke` to probe the four processes. Use the [rubric](REQUIREMENTS.md) to review live evidence. Each run should identify the commit, environment, time, client count, fixture, expected result, observed result and sanitized evidence.

## Storage integration

Run `pnpm test:storage` separately from `pnpm check`. The [integration test](../tests/storage.integration.ts) uses a unique Compose project, generated credentials and dynamically assigned loopback ports.

1. Build a temporary environment file from the single-quoted password template with a literal dollar sign. Use it for Compose and verify Node can authenticate. Run migrations twice on a fresh database and seed twice. Verify disjoint memberships, all four roles and canonical email constraints.
2. Check duplicate memberships, unauthorized writers, stale revisions and duplicate updates. Assert stable storage codes and verify failed writes leave the head unchanged.
3. Race two authorized writes at one revision. Expect one commit and one stale revision error.
4. Replace the PostgreSQL container while keeping its volume. Verify the original bytes and head. Run the membership race in both orders using [observed lock waits](../packages/database/test/revocation.ts). Check that a rolled-back notification stays silent and the idle consumer performs a single scan. Commit a notification, then drop the listener in this temporary database and require a fresh scan on reconnect. The test removes its own volumes during cleanup.

## Mandatory regression run

Use a clean checkout of the candidate revision. Use a supported Node version and the pinned pnpm version from the [setup guide](../README.md#run-locally). Ensure Docker Compose, Chrome and OpenSSL are available. For a complete serial run with deterministic AI responses, execute these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm exec tsx --test --test-concurrency=1 tests/*.integration.ts
```

The [fixture](../tests/storage-fixture.ts) creates a unique Compose project and dynamic loopback ports. The performance check serves the production web bundle. The other browser checks exercise the local test stack. The [provider run](#ai-facilitator) requires a separate opt-in. Retain counts and timings for each environment in the [acceptance matrix](#acceptance-matrix).

## Board integration

Run `pnpm test:board` with Docker Compose and Google Chrome installed. The [browser test](../tests/board.integration.ts) uses Playwright Chromium when the CI environment variable is set. The test starts Vite, API and sync on temporary ports and uses the same [disposable storage fixture](../tests/storage-fixture.ts) as the database suite.

1. Open independent owner and editor browser contexts. Drag a sticky, edit its text and PATCH its width concurrently. Compare the rendered notes and REST result.
2. Reject missing credentials, viewer writes, malformed changes and mismatched retries. Confirm the log head and visible state are unchanged.
3. Disconnect the editor, append text locally and prepend text as owner. Reconnect and verify both edits survive. Change the writer fence and verify a valid PATCH now fails without publishing.
4. Restart sync, retry saved REST and socket requests, reload a browser and compare the board again. Finally change the same coordinate from disconnected replicas and require both clients to agree with REST on one of the two values.

The [Phase 3.1 scenarios](../tests/board-hardening.ts) also check cursor position and backward selection, merged text at 4,097 units with either browser offline, pending edits across restart and a temporary PostgreSQL append failure. Playwright drops a successful create response and compares the original request and retry. REST checks cover malformed text, multilingual replay and mixed-case UUID retries after restart.

## Canvas engine

After `pnpm build`, run `pnpm exec tsx --test tests/canvas.integration.ts` with Docker Compose and Chrome. The [canvas suite](../tests/canvas.integration.ts) compares editor and viewer contexts with the stored object list. Check zoom at the pointer, cancellation, resize from opposite corners, reopening, selection and navigating as a viewer. The [geometry tests](../tests/geometry.test.ts) cover camera and schema boundaries.

## Drawing tools

After `pnpm build`, run `pnpm exec tsx --test tests/drawing.integration.ts`. The [drawing suite](../tests/drawing.integration.ts) uses an owner, an independent editor and a viewer in Chrome. Create all six objects, resize the rectangle and ellipse and compare the line with the stored board. Disconnect the editor, move a frame and change a label offline. Reconnect, undo and redo the movement, then reopen both editors. Compare object IDs, labels, endpoints and dimensions. Check creation undo and redo and a rejected connector reference.


## Authentication

Run `pnpm test:auth` with Docker Compose and Chrome. The [account suite](../tests/auth.integration.ts) starts the real services in account mode. Race registrations with the same normalized email, reject invalid credentials and passwordless fixtures, verify a stored hash and session digest, and deny access to another account's board.

After restarting sync, open a socket and block an HTTP write on the board lock. Log out, release the lock and require both the queued request and a new socket edit to fail. Test expiry on another session and confirm the head stays unchanged. Verify throttling separately at the end.

The [browser scenarios](../tests/auth-browser.ts) register, edit a sticky and sign back in at phone width. Expire a session after join to exercise HTTP 401, then shorten a second session before join to exercise the socket timer. Both paths leave the text readable and return to sign-in on logout. Stop sync alone, type a draft, cancel sign-out and simulate a logout 503. Confirm the draft survives both attempts. Retry against the real API, check session revocation and verify the last saved text after restart.

## Workspaces and sharing

Run `pnpm test:workspaces` with Docker Compose and Chrome. The [integration suite](../tests/workspaces.integration.ts) launches four independent browser contexts, the real API and sync service, and disposable storage.

1. Create and reopen a board. Register through an editor invitation. Accept commenter and viewer invitations and verify all three can see only the granted board in that workspace.
2. Exercise [invitation expiry and competing acceptance and revocation](../packages/database/test/sharing.ts). Reject reused links and owner grants. A current member cannot use a link to change roles.
3. Deny member management to non-owners and protect the last owner. Transfer the only owned board to another user and verify sign-in still works.
4. Downgrade an editor live and again while offline. Keep the draft separate on reconnect. Try a real [socket write](../apps/sync/test/auth-socket.ts) after the downgrade and verify the head stays fixed. Restart sync and compare all browsers.
5. Reload a board and check that a valid session works. Repeat after expiry and revocation. Reject cookie restoration from a mismatched origin.

## Local collaboration

After `pnpm build`, run `pnpm exec tsx --test --test-concurrency=1 tests/evaluation.integration.ts tests/tls.integration.ts` with Docker, Chrome and OpenSSL. The evaluation test waits for the actual one-minute login and registration windows. Use `pnpm exec tsx --test --test-concurrency=1 tests/*.integration.ts` to include the earlier suites.

The [evaluation harness](../tests/evaluation.integration.ts) first races REST creates and patches on a fresh board and checks all six types in independent browsers. It tests role restrictions on both transports, independent session isolation, authenticated viewer cursors, zoom, cursor cleanup, spoofed identity rejection and reconnect. Then it runs six separate Chromium processes with the two writable evaluation credentials. The second run uses eleven separate accounts in eleven independent contexts on another board. An additional viewer reopens each board. Each writer edits its own sticky while REST updates the width and creates new objects. Every writer then inserts a unique tag on one shared sticky. Every tag must occur once on every replica. The order may vary between runs.

The test reports elapsed milliseconds using the runner's monotonic clock. Maximum join includes navigation and browser authorization up to the live state. Independent edits include the REST mutations and replica comparisons. The shared-object interval covers typing through convergence. Reopen measures a fresh view through live state. Durations exclude fixture and browser startup. Treat them as local samples on small boards. Use Phase 12 for the 2,000-object protocol.

## Evaluation contract

1. With the evaluation flag enabled, call `POST /api/eval/session` twice. Validate the five [response fields](API.md), distinct boards and four independent principals per session.
2. Use each bearer token against `GET /api/boards/{board_id}/objects`. Confirm authenticated reads and isolation between sessions. Check missing credentials and invalid tokens.
3. As owner and editor, call `POST /api/boards/{board_id}/objects` for sticky, rect, ellipse, text, connector and frame. Check the returned ID and required GET fields. PATCH each via `/api/boards/{board_id}/objects/{id}`. Confirm untouched fields persist.
4. Repeat mutations as commenter and viewer. Expect denial and unchanged board state. Exercise socket writes and role revocation too.
5. Overlap many REST writes, then open several independent browsers. Repeat with browsers already connected. Compare IDs, geometry and text across REST and canvas without refresh. Verify a board edit from a browser appears in GET.

## Acceptance matrix

See the [Phase 14 local results](../PROGRESS.md#phase-14-local-verification) for observed outcomes by row. Record a separate set of results at the public URL.

| Case | Exercise | Pass condition |
| --- | --- | --- |
| M1 | Register, create workspace and board, share by role, revoke link and change a connected editor to viewer | Server enforces the new access on HTTP, socket and queued job paths. Other boards stay isolated. |
| M2 | Create all six types, pan, zoom, select, move, resize, attach connectors and use per-user undo and redo | Shapes remain editable. A local undo preserves a second user's unrelated change. |
| M3a | Six separate browsers edit at once with unique tagged inserts, moves and text edits | Every expected independent change is present. Cursors and names appear and clear on disconnect. |
| M3b | Repeat with 10+ concurrent editors, including simultaneous edits of the same object | Replicas converge. Independent fields survive. Check deterministic same-field conflicts separately. |
| M3c | Partition two clients, edit both sides, reload the offline client and reconnect in both orders | Pending changes survive and merge without duplicate objects. |
| M4 | Compact during edits, restart, restore a version and reconnect an old client | Snapshot plus tail matches full replay. Restore survives restart. Stale changes cannot overwrite it silently. |
| M4 / G2 | Load 2,000 objects and pan repeatedly | Interactive load under 2 seconds. Report frame timing and visible stalls separately. |
| M5 | Start a thread, reply, mention a teammate, follow the notification | Correct recipient and object. No duplicate notification on retry or disclosure across boards. |
| M6a | Group selected stickies | Labelled groups cover selected IDs once and preserve unselected notes. |
| M6b | Generate a URL shortener diagram | Shapes and connectors can be individually edited. |
| M6c | Summarise a board containing a decision and assigned next step | Result contains a grounded summary and action items. |
| M6 shared | Watch each job from two clients. Reconnect a different editor and undo. Repeat with worker retry and changed inputs. | Visible progress, one shared result and one safe reversal. No duplicate result or silent loss of later edits. |

## Offline and history

Run `pnpm test:history` with Docker and Chrome. The [browser suite](../tests/history.integration.ts) takes two accounts offline, edits opposite ends of a sticky and reloads both tabs with networking disabled. It reverses the reconnect order on the second pass. It saves a named version through the UI, checks editor restore denial and board isolation, restores as owner and reconnects a stale editor. Verify the backup, recovered draft, reopened editor and restarted sync service.

The [writer regression](../apps/sync/test/recovery.ts) maintains an independent full replay during 70 commits. It compares a newly opened writer with that replica, repeats a compacted operation, corrupts the latest checkpoint and checks fallback. The suite restarts PostgreSQL before reopening. It also races a prefix checkpoint against a later append, advances a second writer’s head and changes the fence. The [workspace check](../tests/workspace-browser.ts) covers permission loss during a partition.

The same history run takes a custom-format PostgreSQL dump of the disposable database and restores it into a fresh database inside that test project. The restored writer must read checkpoint 68 and replay changes 69–71 to match an independently reconstructed document. Retrying the first operation must keep the head at 71. One new edit must survive a second open at 72 while the source stays at 71. The fixture removes the archive and both databases during cleanup.

## Comments and mentions

Run `pnpm test:discussion` with Docker and Chrome. The [integration suite](../tests/discussion.integration.ts) registers an owner, editor, commenter, viewer and outsider. It uses disposable PostgreSQL and runs the migration command twice. An owner posts on a second object and a commenter opens another thread through canvas picking. Check all of the following.

- A commenter replies and selects a teammate with `@`. Compare the canvas with REST before and after. The commenter’s object PATCH fails with 403. The viewer reads the discussion and both posting paths reject the viewer.
- Submit identical requests concurrently with a repeated recipient. Verify a single committed comment and inbox event. Try a conflicting request body, an invalid object, a foreign recipient, a different board and a forged author ID. Confirm the transaction left no partial thread.
- Move a note, follow the notification in Chrome and check the focused thread and read state. Repeat from the dashboard. Restore a version that excludes an object and reply on the detached thread. Restart sync and reopen the discussion. Restore the original object and verify the same thread and pin.
- Delete the disposable commenter’s board grant. Check that subsequent reads, posts, replies and notification acknowledgement fail or return an empty inbox. Other participants retain the discussion and board access.

## Railway container

Run `pnpm test:railway` on a machine with Docker Compose, pnpm and Chrome. The [image test](../tests/railway.smoke.ts) uses an isolated database, local-only browser origin, a dynamically assigned loopback port, one CPU and a 512 MiB application container. It enables evaluator mode, tests an editor WebSocket and an owner HTTP creation, then checks the viewer response. The second browser context submits a summary in account mode and checks that a missing key reaches the UI as an explicit error. No service is provisioned on Railway. See the [hosting settings](DEPLOYMENT.md#railway-package) for the remaining checks.

## AI facilitator

Run `pnpm test:ai` for the [browser scenario](../tests/ai.integration.ts) with deterministic responses, disposable PostgreSQL, a notification-driven worker and separate Chrome sessions. It needs Docker and Chrome. Run these commands from the repository root for an optional real Groq check with the local key.

```sh
pnpm build
LIVE_GROQ=1 node --env-file=.env --import tsx --test tests/ai.integration.ts
```

The live-provider option sends synthetic content to Groq and uses provider quota. It finishes after the three workflows. Check that six selected notes move into themes, that the URL shortener diagram has connected editable components and that the summary includes the stated decision and an action quote. After each job, a second editor reloads and reverses it while a viewer watches. Confirm the original board state and check that the viewer cannot undo.

The durable queue test stops the worker, issues duplicate submissions and checks that both replies identify the same queued job. It then stops sync, restarts generation and waits for a persisted applying result. On restart sync must publish exactly one edit. An expired lease, backoff or cancellation must still respect the current job state.

The deterministic run also replays a completed job after worker and sync restarts, drags a diagram node, checks connector projection and tries undo after a later edit. It injects one diagram with a missing endpoint and expects exactly one board change after recovery. Two consecutive invalid results must fail with the revision unchanged. It also simulates a timeout, changes source text, revokes an editor, cancels work and restores an earlier version during generation. Check for duplicate or stale changes. Repeat the three workflows on the submission deployment when publication resumes and record hosted evidence separately.

## Measurement protocol

Run `pnpm test:performance` from the repository root with Docker Compose and Chrome installed. The [performance test](../tests/performance.integration.ts) builds the production bundle and starts Vite preview, the API and sync on loopback ports. It creates a disposable account and checks that the target board is empty before writing a Yjs checkpoint in temporary PostgreSQL. Fixture setup and Chrome startup finish before measurement.

- **Fixture.** Use deterministic UUIDs and labels on a 50 × 40 grid with 240 × 180 spacing. Cycle through 334 sticky notes, 334 rectangles and 333 each of ellipses, text boxes, linked connectors and frames. Each connector joins the rectangle and ellipse preceding it. The camera opens at the origin at 100% zoom.
- **Opening.** Start the browser clock at navigation to the authenticated board URL. Wait for Live, all 2,000 objects in the local document, and a mounted text editor. Allow two animation frames for paint. The timer includes application startup and session restoration. A fresh browser context with the registered session provides each cold sample. After the IndexedDB save, reload the same page for its warm sample. Keep the server running across all five pairs. Only the first cold opening includes the initial writer load.
- **Profile.** The browser records the times of socket open, state message delivery, completion of the synchronous message handler and interactive paint. Socket wait includes server work and transport. Handler time includes parsing, validation, CRDT application and synchronous cache work. The final interval includes React rendering, layout and frame scheduling. Snapshot bytes and state message length describe different encodings.
- **Panning.** In a 1,440 × 900 viewport, drag the hand from (1230, 490) to (210, 490) and back twice with 60 steps per leg. Sample the transformed scene on animation frames and report intervals between changes, including gaps above 50 ms. The stall threshold is a local diagnostic. Check that distant objects enter and leave the rendered scene. Select and move a note, edit it in a second browser context and verify both changes. Fit the board and count all 2,000 objects.
- **Reporting.** The command prints individual loads, nearest-rank p50 and p95, maximum and misses. Any opening of 2,000 ms or more fails this local test. The competition specifies no percentile rule. With five samples the p95 is the maximum. See [local results](../PROGRESS.md#phase-12-performance--27-december-2026).

For hosted acceptance, repeat the fixture on an isolated test board using the public application URL. Record the revision, browser, device, cache state, network conditions and server region. Repeat the route and two-client edits. Record every opening, timing miss and visible stall separately.

## Optional and release checks

- G1 — Open exported PNG, SVG and PDF files and inspect text, connectors and bounds. Instantiate both retrospective and user journey templates.
- Bonus — Confirm speech creates an editable sticky, critique posts anchored comments and clients on two distinct sync instances exchange edits over Redis Pub/Sub. Interrupt one instance and verify recovery.
- Engineering — Run type checks, unit tests, integration tests and browser flows from a clean checkout. Repeat the contract and critical flows on the deployed URL with isolated test boards. Record failures and untested cases in [progress](../PROGRESS.md).

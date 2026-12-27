# Mirro implementation checklist

Follow the [roadmap](ROADMAP.md) for dates, dependencies and shared quality checks. Phase numbers are stable across both files. Start with the first unchecked task whose prerequisites are met. Use the [brief](docs/REQUIREMENTS.md) to resolve scope questions.

Check a task only after verifying it. Finish a phase when its acceptance criteria and the [phase checks](ROADMAP.md#how-to-run-a-phase) pass. Record evidence and blockers in [progress](PROGRESS.md). A local pass still needs live verification for competition credit.

## Phase 0 Planning

**Depends on** no earlier phase.

- [x] Compare the three captures with the [competition brief](docs/REQUIREMENTS.md), including ambiguities and scoring.
- [x] Document the proposed architecture, storage, API, CRDT, AI and user flows.
- [x] Map delivery phases to acceptance tests, deployment and walkthrough preparation.

**Acceptance criteria** — The [README](README.md) links to the other 15 foundation files. The roadmap and checklist agree on all phases and prerequisites.

## Phase 1 Project setup

**Depends on** [Phase 0](#phase-0-planning).

- [ ] Verify the GitHub repository creation time against the brief unlock. Record eligibility without exposing personal data.
- [x] Exclude personal screenshots, secrets, tokens and local environment files from Git and container builds.
- [x] Scaffold pnpm workspaces for web, API, sync, worker and shared packages. Pin dependencies and generate a lockfile.
- [x] Apply a shared strict TypeScript configuration to every app, package and test. Use TSX for JSX.
- [x] Configure ESLint and Prettier. Check for circular imports and prevent shared packages from importing apps.
- [x] Add root scripts and CI for formatting, linting, type checks, tests and builds. Include a smoke test for each app.
- [x] Prepare Docker Compose, placeholder environment configuration and documented startup commands.
- [x] Select a host supporting HTTPS, WebSockets and background workers. Groq and its local credential passed the [Phase 11 check](docs/TESTING.md#ai-facilitator).

**Acceptance criteria** — From a fresh checkout, install with the lockfile, start all four processes and run the same checks as CI. Confirm no private files are tracked. Record the repository eligibility check.

## Phase 2 Database

**Depends on** [Phase 1](#phase-1-project-setup).

- [x] Start PostgreSQL and Redis with health checks and persistent volumes.
- [x] Configure Drizzle and a typed database package. Create initial migrations for accounts, memberships, boards and the update log.
- [x] Enforce unique memberships, board update sequences and operation IDs.
- [x] Add repeatable fixtures for two isolated boards and four roles. Keep fixture credentials local.
- [x] Configure CI to run migrations and integration tests against an empty database. Run the same test locally.
- [ ] Verify the hosted CI result after connecting the GitHub repository.
- [x] Restart storage and verify committed records. Enqueue and consume a test job through Redis.

**Acceptance criteria** — Run migrations on an empty database, seed twice without duplicates, reject a duplicate update and verify the original data after restart. Record the queue round trip. See [storage design](docs/DATABASE.md).

## Phase 2.1 Storage hardening

**Depends on** [Phase 2](#phase-2-database).

- [x] Verify single-quoted passwords containing dollar signs in Compose and Node.js.
- [x] Restrict development seeds by target and environment. Keep migrations independent.
- [x] Exercise both lock orderings when a permission downgrade overlaps an append.
- [x] Normalize email keys and enforce whitespace and uniqueness checks through a new migration.
- [x] Expose stable storage error codes and cover duplicate retries with current and stale heads.

**Acceptance criteria** — Run the workspace suite and disposable storage test. Confirm that a downgrade committed first blocks a pending edit without advancing the board head.

## Phase 3 CRDT foundation

**Depends on** [Phase 2.1](#phase-21-storage-hardening).

- [x] Define a shared Yjs board model with stable object IDs, independent geometry fields and collaborative text.
- [x] Build a minimal sticky-note editor and a REST caller using the same board writer.
- [x] Use isolated test principals with edit and read-only permissions. Validate socket updates before changing live state.
- [x] Persist accepted updates before acknowledgement and broadcast. Deduplicate retries and replay after restart.
- [x] Compare a concurrent move, text insertion and REST field change across two independent browsers.
- [x] Disconnect one client, edit both sides, reconnect and test same-field conflicts separately.
- [x] Document whether the proposed WebSocket adapter supports validation and ordered persistence.

**Acceptance criteria** — Both clients and REST return identical object IDs and values after reconnect and server restart. Independent changes survive. A rejected edit leaves the live board and durable log unchanged. See [CRDT design](docs/CRDT.md).

## Phase 3.1 Collaboration hardening

**Depends on** [Phase 3](#phase-3-crdt-foundation).

- [x] Preserve concurrent insertions past the input limit in either order and allow the note to be shortened.
- [x] Validate Unicode and normalize operation and object UUIDs before lookup and fingerprinting. Test retries after restart.
- [x] Preserve the request ID and payload when a create response is lost. Verify only one note appears.
- [x] Preserve the cursor and selection when another browser edits the same text.
- [x] Retry temporary failures with bounded backoff. Verify pending edits survive a sync restart and denied writes stop replay.
- [x] Simplify status handling, share validation limits and reuse the note list on acknowledgement.

**Acceptance criteria** — Two browsers and REST agree on the complete text after reconnect. Retried requests leave one committed result. Invalid text leaves existing notes intact. See [regression scenarios](tests/board-hardening.ts).

## Phase 4 Authentication

**Depends on** [Phase 2](#phase-2-database).

- [x] Implement validated registration and password hashing. Test duplicate identities and invalid input.
- [x] Implement sign-in, session expiry and logout. Keep credentials out of logs.
- [x] Resolve the authenticated principal from HTTP bearer credentials and socket authentication.
- [x] Reject missing, invalid, expired and revoked credentials. Recheck existing connections after logout.
- [x] Verify account creation, private sticky editing and sign-out in a browser. Check the saved board after signing back in.
- [x] Race logout against a blocked board append and verify the revision stays unchanged.

**Acceptance criteria** — A signed-in user can access a protected HTTP route and socket. After logout neither a new request nor an existing socket can perform a protected write. Board-specific permissions follow in Phase 5.

## Phase 4.1 Browser session recovery

**Depends on** [Phase 4](#phase-4-authentication).

- [x] Handle a board HTTP 401 and socket expiry consistently. Keep authorization denials distinct.
- [x] Let users cancel sign-out with pending edits or confirm discarding unsaved work.
- [x] Preserve drafts after a failed logout. Retry while sync is down and check session revocation.
- [x] Test scheduled expiry, HTTP expiry and returning to sign-in from an expired board.

**Acceptance criteria** — Expiry leaves notes readable and stops edits. During a sync outage, cancelling sign-out or receiving a 503 preserves the draft. Successful logout revokes the session and the next sign-in shows the last saved text.

## Phase 5 Workspaces

**Depends on** [Phase 3](#phase-3-crdt-foundation), [Phase 4.1](#phase-41-browser-session-recovery).

- [x] Build the dashboard to create, list and reopen workspaces and boards.
- [x] Allow sign-in without an owned board. Restore valid sessions on refresh and reject expired or revoked sessions.
- [x] Persist workspace membership and board roles. Keep at least one owner.
- [x] Extend account sessions to shared workspaces. Enforce owner, editor, commenter and viewer permissions on HTTP and socket operations.
- [x] Issue role-scoped share links and support invitation acceptance and revocation.
- [x] Test cross-board isolation and revoked invitations. Keep a downgraded editor connected as a live viewer and disable editing.

**Acceptance criteria** — Exercise the [access matrix](docs/API.md) with four accounts. A downgraded editor immediately loses write access on both transports. Another workspace's board stays inaccessible. Test comments, restore and AI permissions again when those actions exist.

## Phase 6 Canvas engine

**Depends on** [Phase 3](#phase-3-crdt-foundation), [Phase 5](#phase-5-workspaces).

- [x] Render a board viewport with infinite pan and pointer-centred zoom.
- [x] Map screen and board coordinates consistently for input, selection and rendering.
- [x] Keep independently created notes discoverable when two people add them at the same position.
- [x] Implement single selection, multi-selection and resize handles.
- [x] Route drag and resize gestures through shared board operations. Keep viewport and selection local.
- [x] Handle keyboard focus, gesture cancellation and read-only interaction.

**Acceptance criteria** — At multiple zoom levels, select, move and resize a sticky, then reopen the board and compare geometry. A viewer can navigate without mutating the document. See [interaction design](docs/UI_UX.md).

## Phase 7 Drawing tools

**Depends on** [Phase 6](#phase-6-canvas-engine).

- [x] Create and edit sticky notes and standalone text with inline keyboard input.
- [x] Draw rectangles and ellipses. Confirm dimensions persist after resizing.
- [x] Connect objects and update endpoints when connected shapes move.
- [x] Group objects in frames and move frame contents together.
- [x] Expose tools through the toolbar with keyboard shortcuts and accessible labels.
- [x] Group each completed gesture into one personal undo step. Exclude remote edits from local undo and redo.

**Acceptance criteria** — Create and reopen all six object types. Move a connected shape and verify its endpoint follows. Undo and redo a move while a second user edits text. The second user's change survives.

## Phase 8 Realtime collaboration

**Depends on** [Phase 7](#phase-7-drawing-tools).

- [x] Connect the full canvas to the shared writer. Publish authenticated names and live cursors, clearing presence on disconnect.
- [x] Gate the evaluation hooks behind an environment flag. Test disabled and enabled modes.
- [x] Implement `POST /api/eval/session` with one board, four users and the five exact response fields from the [API contract](docs/API.md).
- [x] Implement `GET /api/boards/{board_id}/objects` and `POST /api/boards/{board_id}/objects` for all six types.
- [x] Implement `PATCH /api/boards/{board_id}/objects/{id}` and preserve unspecified fields.
- [x] Verify small API objects across two open browsers, retain drawing defaults and reject invalid dimensions.
- [x] Exercise all four bearer tokens, invalid credentials and isolation between two evaluation sessions.
- [x] Deploy the web, API and sync services with HTTPS and secure WebSockets. Enable evaluation hooks on the live test deployment.
- [ ] Configure trusted proxy addresses for the deployment. Verify separate authentication limits for distinct source IPs and reset after the limit window.
- [x] Issue concurrent REST writes before and during browser sessions. Compare live views, reopened boards and GET results.
- [x] Run six independent browsers editing simultaneously and check for lost edits.
- [x] Run a separate 10+ concurrent editor test including same-object changes. Capture initial load and concurrency timings.

**Evidence.** The [evaluation suite](tests/evaluation.integration.ts) provisioned four roles and compared independent Chrome replicas against REST. [Local TLS](tests/tls.integration.ts) and proxy tests cover the local stack. The [Railway results](PROGRESS.md#railway-verification) include both live collaboration runs.

**Acceptance criteria** — On the live URL, verify exact evaluation payloads and role enforcement. Both concurrency runs converge without losing independent edits. Cursors disappear on disconnect and API changes appear without refresh.

## Phase 9 Offline and history

**Depends on** [Phase 8](#phase-8-realtime-collaboration).

- [x] Cache the board in IndexedDB by user, board and generation. Show offline, pending and saved states.
- [x] Retain pending changes across offline reloads. Merge after reconnect in both connection orders.
- [x] Recheck access before replay. Preserve rejected work separately when permissions change.
- [x] Write consistent snapshots and compact incremental updates while edits continue.
- [x] Compare snapshot plus subsequent updates against full replay after a restart.
- [x] Save, list and preview versions. Restrict restore to authorized users and preserve the pre-restore state.
- [x] Reconnect a stale client after restore and verify it cannot silently overwrite the restored version.
- [x] Refresh an outdated head before restaging and retire a writer that loses its fence. Rejoin clients on generation changes.

**Local evidence.** The [history suite](tests/history.integration.ts) reloads two offline editors in Chrome and exercises save, preview, restore, backup and generation changes. The [recovery check](apps/sync/test/recovery.ts) compares full replay with a reopened board after a database restart, corrupts the newest checkpoint, races compaction with another append and rejects a retired writer.

**Acceptance criteria** — A browser reload during a network outage preserves both users' independent edits after reconnect. Compacted state matches full replay. A restored version survives restart and stale clients cannot replace it.

## Phase 10 Comments

**Depends on** [Phase 5](#phase-5-workspaces), [Phase 7](#phase-7-drawing-tools).

- [x] Add object-anchored threads and replies using stable IDs.
- [x] Enforce comment permissions independently of object-edit permissions.
- [x] Resolve mentions against authorized board members and deduplicate notification delivery.
- [x] Open the referenced object and thread from a notification.
- [x] Handle deleted objects without losing the conversation. Test access after membership removal.

**Local evidence.** The [discussion suite](tests/discussion.integration.ts) used independent accounts, checked the inbox under concurrent retries, followed notifications from the board and dashboard and verified detached conversations across restore, restart, reattachment and membership removal. The [input checks](tests/discussion.test.ts) cover malformed posts and identity spoofing.

**Acceptance criteria** — A commenter can reply and mention a teammate without moving the object. The teammate gets exactly one notification after a retry. Viewers cannot post and removed users cannot read the discussion.

## Phase 11 AI facilitator

**Depends on** [Phase 9](#phase-9-offline-and-history).

- [x] Select and configure a real provider through a server-side adapter. Add deterministic fixtures for tests.
- [x] Run asynchronous jobs through the worker. Display progress, errors and retry options without blocking the canvas.
- [x] Implement M6a by clustering selected sticky notes into labelled themes while preserving unselected notes.
- [x] Implement M6b by generating editable shapes and connectors from a URL shortener prompt.
- [x] Implement M6c by writing a board summary and action items as editable content.
- [x] Validate structured output and recheck access, generation and affected inputs before applying results.
- [x] Commit each result as one CRDT edit with a durable undo record. Deduplicate job retries.
- [x] Test shared undo by a different editor after reconnect. Preserve unrelated edits and surface conflicts with later work.
- [x] Exercise provider timeout, malformed output, role revocation and worker restart after commit.

**Evidence.** The [Groq run and deterministic checks](PROGRESS.md#phase-11-ai-facilitator--27-december-2026) passed on disposable boards. The [Railway results](PROGRESS.md#railway-verification) cover live execution and shared undo.

**Acceptance criteria** — Run [all three workflows](docs/AI.md) on the live deployment with a real provider. Observe progress and one synchronized result per job. A second editor can reverse each clean result once, viewers observe the change and retries produce no duplicates.

## Phase 12 Performance

**Depends on** [Phase 9](#phase-9-offline-and-history).

- [x] Seed a reproducible 2,000-object board with all six types. Record the object mix and test environment.
- [x] Measure cold and warm opening times through the first interactive viewport with the full document available.
- [x] Profile snapshot decoding, network transfer and rendering. Optimize the measured bottleneck.
- [x] Measure G2 smooth panning over a fixed route. Record frame times and visible stalls.
- [ ] Repeat the same live measurements after changes. Check editing, selection and sync at scale.

**Local evidence.** The [benchmark](PROGRESS.md#phase-12-performance--27-december-2026) repeated all measurements after viewport filtering and verified selection, movement and two-client synchronization. The hosted benchmark is pending.

**Acceptance criteria** — Demonstrate a live 2,000-object board loading in under 2 seconds. Report individual timings and panning behaviour separately using the [measurement protocol](docs/TESTING.md#measurement-protocol). Record misses and any remaining stalls.

## Phase 13 Additional features

**Depends on** [Phase 7](#phase-7-drawing-tools), [Phase 10](#phase-10-comments), [Phase 11](#phase-11-ai-facilitator), [Phase 12](#phase-12-performance).

**Deferred.** Finish mandatory verification, deployment and submission first. Exports, templates and bonus items remain optional.

- [ ] G1 — Export PNG and check bounds and text.
- [ ] G1 — Export SVG and inspect shapes and connectors.
- [ ] G1 — Export PDF and inspect the rendered page.
- [ ] G1 — Instantiate editable retrospective and user journey templates.
- [ ] Bonus — Convert voice to an editable sticky note. Handle denied microphone access.
- [ ] Bonus — Generate AI system design critique as comments on the appropriate objects.
- [ ] Bonus — Run two distinct sync instances using Redis Pub/Sub. Test cross-instance edits, presence and recovery after interruption.

**Acceptance criteria** — For each shipped item, demonstrate the listed behaviour on the live link. Verify that exported files open and that template edits sync. Record deferred items separately and leave their boxes unchecked. This phase is optional.

## Phase 14 Quality assurance

**Depends on** [Phase 10](#phase-10-comments), [Phase 11](#phase-11-ai-facilitator), [Phase 12](#phase-12-performance).

- [x] From a clean checkout, run formatting, linting, strict type checks, builds and unit tests for all workspaces.
- [x] Run database, API, sync and worker integration tests with isolated fixtures.
- [x] Run browser tests for M1–M6, including reconnect, history, comment permissions and shared AI undo.
- [x] Repeat the exact evaluator contract, six-browser and 10+ editor scenarios on the live candidate.
- [ ] Repeat the live 2,000-object measurements and verify each included Phase 13 feature.
- [x] Run an isolated PostgreSQL dump and restore. Verify replay, duplicate delivery and independent edits on the restored copy.
- [ ] Exercise deployment recovery with the chosen hosting provider and confirm the public endpoints recover.
- [x] Fix the invalid diagram failure, add regression coverage and rerun the affected checks locally.
- [x] Keep the board header steady while typing and verify focus, persistence and delayed sync feedback in Chrome.
- [ ] Update setup commands, configuration examples, known limitations and walkthrough evidence. Rehearse once.

**Local evidence.** [The Phase 14 results](PROGRESS.md#phase-14-local-verification) cover the clean checkout, browser matrix, real-provider run and recovery drill. The walkthrough needs a timed rehearsal. The [Railway results](PROGRESS.md#railway-verification) cover the first hosted checks.

**Acceptance criteria** — Record the tested revision and results for every row of the [acceptance matrix](docs/TESTING.md#acceptance-matrix). Confirm a clean build, passing mandatory live checks and no unresolved critical regressions. Identify any failed or untested cases explicitly.

## Phase 15 Release

**Depends on** [Phase 14](#phase-14-quality-assurance).

- [x] Prepare the local application image and private PostgreSQL queue. Verify recovery and the single public port with disposable storage.
- [x] Check the submission form and confirm signed-out access to the live app and public GitHub repository.
- [x] Prepare the [README](README.md), [`.env.example`](.env.example) and [root architecture guide](ARCHITECTURE.md). Test four temporary logins.
- [ ] Verify the published files and both portal links. Recheck repository creation after unlock and the submission deadline.
- [ ] Review repository history and release artifacts for credentials, private screenshots and local configuration.
- [x] Deploy the verified revision following the [release checklist](docs/DEPLOYMENT.md). Confirm storage, worker, HTTPS, WebSocket and evaluation flag health.
- [ ] Repeat mandatory checks on the final live URL. Record the URL, revision, environment and results. Retest any last-minute changes.
- [ ] Rehearse the [20-minute walkthrough](docs/WALKTHROUGH.md) using actual code for CRDT conflicts, snapshot and update storage and shared AI undo.
- [ ] Submit the live link and public repository through the portal before 27 December 2026, 11:59 PM IST.
- [ ] Save submission confirmation and verify the submitted links remain available for judging.

**Acceptance criteria** — The portal confirms Round 2 submission. The public repository and live URL open independently, the deployed revision matches the recorded evidence and the walkthrough fits 20 minutes.

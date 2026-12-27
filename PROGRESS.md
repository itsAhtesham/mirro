# Project status

**27 December 2026 · Phase 15 release.** The [live deployment](https://mirro-production-7b29cc7e.up.railway.app) is running on Railway. Remaining work includes hosted QA, the timed walkthrough and submission.

## Documentation review

| Batch | Files | Checked against the captures |
| --- | --- | --- |
| 1 | AGENTS, REQUIREMENTS, ARCHITECTURE, TECH_STACK | S1 round rules and service boundaries, S2 feature scope and S3 rubric. Technology choices are proposals. |
| 2 | DATABASE, API, CRDT, AI | S1 paths and JSON fields, S2 merge, persistence and AI requirements, S3 shared undo question. |
| 3 | UI_UX, TESTING, DEPLOYMENT, WALKTHROUGH | S1 live evaluation, S2 interactions and S3 test scenarios and walkthrough topics. |
| 4 | ROADMAP, TASKS, PROGRESS, README | S1 deadline and weighting, S2 required and optional work, S3 scoring and evidence. |

## Confirmed engineering standard

Use strict TypeScript throughout the application and tests. Follow the [modular coding conventions](AGENTS.md). All workspaces inherit the strict compiler settings. The GitHub Actions workflow stays local and is excluded from the published branch. No hosted CI run has been observed.

## Open decisions

- Confirm the portal deadline because the stated duration differs from the dates. The public repository was created after the captured unlock date. Check any additional eligibility rules before submission.
- Repeat the 2,000-object benchmark on the deployed revision. Confirm the browser access flow for evaluation if additional portal instructions appear.
- Shared undo permits any current editor or owner to reverse a safe AI action. Read-only participants see the result. The screenshots do not settle later conflicting edits or grant viewers write access.
- Railway hosts the app and private database. Check trial availability and provider quota during judging.

## Phase 0 complete · 22 December 2026

Reorganized the [roadmap](ROADMAP.md) and [checklist](TASKS.md) into Phases 0–15. Local documentation checks verified matching phase names and prerequisites, acceptance criteria, checklist states, rubric values and internal links. The initial rubric check also matched numeric dependencies. Restricting it to the scoring table resolved that check. This review covered planning only.

## Phase 1 local verification · 22 December 2026

Local checks on the scaffold following `67d2db5`, using pnpm 10.33.4.

| Check | Observation |
| --- | --- |
| Workspace and privacy | Four apps and five packages discovered. Git ignores all three personal screenshots and local environment files. The index excludes them. Docker ignore rules also cover those paths. |
| Build and tests | `pnpm check` passed on Node 20.19.0. An initial root type check missed Vite's CSS declarations. Adding the client types fixed it. All 13 tests passed. |
| Boundaries | Temporary invalid imports triggered all three dependency rules. Removed the fixtures and confirmed the real graph passes. |
| Fresh copy | Exported the staged files into a clean directory. On Node 22.18.0 the offline frozen install, `pnpm check`, Compose configuration validation, `pnpm dev` and `pnpm smoke` passed. |
| Browser and services | Headless Chrome rendered the React heading. The three local HTTP processes each returned their own health response. Stopped the development processes after verification. |
| Storage smoke test | A disposable Compose project became healthy. PostgreSQL returned 1 from `SELECT 1` and Redis returned PONG. Removed the test containers and volumes. Redis warned about host memory overcommit. No host settings were changed. Restart durability and migrations remain untested. |

## Phase 2 local verification · 23 December 2026

Storage changes following `9fead01` were checked against temporary Compose projects. The tests removed their own containers and volumes. No shared database was migrated or seeded.

- A clean export of the staged source on Node 22.18.0 passed the offline frozen install, `pnpm check` with 20 tests, Compose validation and `pnpm test:storage`. The storage test also passed on Node 20.19.0. Running `pnpm db:generate` found no schema drift.
- Two migration runs and two seed runs produced two boards with eight distinct fixture users. Duplicate memberships, sequences and operation IDs failed as expected. Stale and unauthorized writes did not advance the head. Of two simultaneous writers starting at revision 1, one committed revision 2.
- Replacing the containers preserved the original bytes, operation ID, head and queued job. The test worker consumed the original job and stored the expected response.
- Initial failures were in the tests. The constraint assertion now checks the PostgreSQL error code and constraint name. A timeout waiting for a queue notification led to registering completion listeners before starting the worker and checking the saved result afterward.
- CI includes the storage test. No Git remote is configured, so a hosted run and the public repository eligibility check remain pending. Hosting and model provider selection are also open.

## Phase 2.1 review and verification · 23 December 2026

Reviewed the storage changes following `dd1a3d1`. A clean staged export on Node 22.18.0 passed the frozen offline install, `pnpm check` and `pnpm test:storage`. Local Vitest ran 41 tests. The Docker integration passed on both Node 20 and 22. Drizzle generation reported no schema drift. Hosted CI remains pending.

- **P2 · Password parsing.** Reproduced unquoted dollar expansion. Compose initialized PostgreSQL with a single-quoted test password and Node authenticated with the literal value.
- **P2 · Seeding.** The CLI refused a simulated remote target and refused production even with the opt-in flag. Unit tests cover local hosts, query overrides and explicit development access. No remote database was used.
- **P2 · Permission changes.** The lock tests observed two overlapping transactions. A downgrade committed first left the board at revision 2. In the reverse order the authorized edit committed revision 3, then later writes failed.
- **P3 · Email keys.** The new migration and TypeScript helper reject invalid whitespace and prevent normalized duplicates. Existing databases with invalid rows require review before applying the migration.
- **P3 · Storage errors.** Tests assert typed denial, stale revision and duplicate operation codes, including a retry with an old head. Phase 3 still needs to verify actor and payload for idempotent success.

## Phase 3 review and verification · 23 December 2026

Reviewed the changes following `598d49e`. A clean export of the staged code on Node 22.18.0 passed `pnpm install --offline --frozen-lockfile`, `pnpm check` (46 tests), `pnpm test:storage` and `pnpm exec tsx --test tests/board.integration.ts`. The browser test used local Chrome, disposable Docker services and the built API and sync processes. Drizzle reported no schema drift.

- **Concurrent edits.** Two independent browser contexts and REST agreed on the sticky ID, position (70, 40), width 280 and text `Design`. Offline and online insertions merged into `New Design brief`. The result survived a sync restart and page reload. Conflicting moves converged to one coordinate with two new log entries.
- **Rejections and retries.** Viewer writes, invalid updates and conflicting operation IDs left the board and log unchanged. Advancing the writer fence forced a valid PATCH to fail with 409. Both browsers and REST retained width 280. After restart, replaying accepted REST and socket operations left the head unchanged.
- **P2 · Offline detection, fixed.** In the first browser run, disabling networking left the existing socket open and the editor never showed Offline. The client now closes that socket on the offline event and reconnects on the online event. The browser regression waits for Offline before typing and compares both replicas after reconnect.
- **Local launch.** Started `pnpm dev:board` against a disposable database. Early probes ran before the API was listening. Once the services started, `pnpm smoke` passed. A 390-pixel-wide viewer received the owner's text with creation, movement and editing disabled.
- **Scope.** The [demo](README.md#try-the-shared-board) uses selectable fixture identities on one local board. The [ws adapter](docs/CRDT.md#phase-3-prototype) stages a full copy per edit. Unacknowledged edits disappear if the tab closes. Persistent offline storage, snapshots and compaction belong to Phase 9. No hosted checks ran.

## Phase 3.1 review and verification · 23 December 2026

Reviewed changes following `804bdcd`. A clean export of the staged source on Node 22.18.0 passed the offline frozen install, `pnpm check` (55 tests), `pnpm test:storage` and `pnpm exec tsx --test tests/board.integration.ts`. These local tests used Chrome, PostgreSQL and Redis. See the [browser scenarios](tests/board-hardening.ts) and [editing rules](docs/CRDT.md#phase-31-editing-rules).

- **P1 · Text merge.** Two inserts into 4,095 units previously stopped sync. With either browser offline, both clients and REST retained 4,097 units. Both clients continued editing after shortening the note.
- **P1 · Selection.** The first fix passed the model test but Chrome still moved the caret from 5 to 18. Capturing selection immediately before applying remote data preserved position 5 and the direction of a backward selection.
- **P2 · Replay.** Malformed surrogates returned 400. Multilingual text, emoji and combining characters survived restart. UUID casing changes no longer alter retry identity. A separate upgrade check created and patched an uppercase note with the Phase 3 writer. The new writer accepted lowercase retries without advancing revision 2 and then edited the same note.
- **P2 · Recovery.** Dropping a successful creation response and retrying produced one new note. Eight queued text updates crossed a sync restart. A temporary database constraint blocked an append and the client retried after the constraint was removed. A denied operation stopped replay and retained the draft in the tab.
- **Deferred.** Role downgrades can still interrupt live viewing (Phase 5). Concurrent additions can occupy identical coordinates (Phase 6). Pending work remains in memory. Writer replacement, durable offline recovery and restore are tracked in Phase 9.

## Phase 4 review and verification · 23 December 2026

Reviewed changes following `85ecedf`. A clean staged export on Node 22.18.0 passed the frozen offline install, `pnpm check` (67 unit tests), `pnpm test:storage` and the compiled-service runs of `tests/board.integration.ts` and `tests/auth.integration.ts`. Local services used temporary Docker storage and Chrome. Drizzle generation found no schema drift.

- **Accounts.** Simultaneous registrations with equivalent emails returned 201 and 409. Checked Argon2id password hashes, per-session digests, one-hour expiry, independent logins, invalid credentials, fixture rejection, throttling and isolation between accounts. The demo session endpoint returned 404 in account mode.
- **Logout.** After a sync restart, a protected socket opened with the original token. Logout completed while an HTTP append waited on a PostgreSQL lock. The waiting request returned 401. That socket and new connections rejected revoked credentials. Expiring a different session also blocked writes and the board stayed at revision 1.
- **Browser.** The first browser test matched the sign-in fields during navigation. Targeting the named sticky textbox fixed the test. Registration, editing and logout passed, followed by signing back in at phone width and reading the saved text. Inspected the desktop and mobile forms. A separate unseeded `pnpm dev:auth` launch passed `pnpm smoke` and the account flow. The captured development logs contained none of the generated test password, bearer token or database password.
- **Build.** The initial validator used a control character in a regex. A direct string check passed lint. TypeScript rejected the Argon2 package's ambient const enum with strict module settings. Kept the pinned Argon2id default and verified the encoded hash in unit and integration tests.
- **Scope.** The browser keeps tokens in memory and requires sign-in after reload. Logout revokes one session. A remote idle socket checks revocation on its next action or broadcast. Account mode has one personal board per new account. Rate limits are local to the API process. No hosted verification ran.

## Phase 4.1 review and verification · 23 December 2026

Reviewed changes following `a3a6658`. A clean export of the staged code on Node 22.18.0 passed the offline frozen install, `pnpm check` (67 unit tests) and the compiled-service runs of `tests/auth.integration.ts` and `tests/board.integration.ts`. Chrome used temporary Docker storage. The two-browser suite verified offline merge and replay after restart.

- **Expiry.** Before the fix, a sticky creation returned 401 while the board still showed Live. The [browser tests](tests/auth-browser.ts) now check read-only Expired state and return to sign-in after both HTTP 401 and scheduled socket expiry. A simulated 403 leaves the session active.
- **Sign-out.** Stopped sync while leaving the API available. Cancelling sign-out and a simulated logout 503 preserved the draft and active session. A confirmed retry revoked the session. After restart and sign-in the board showed the previously saved text. Vite reported an expected refused socket connection during the outage.
- **Deferred.** The local Vite proxy shared a throttle allowance between two source IPs. Verify trusted forwarding and independent limits with the deployment proxy in Phase 8. Credentials and unsaved work remain in memory. No hosted checks ran.

## Phase 5 review and verification · 23 December 2026

Reviewed changes following `fb34cba`. A clean staged export on Node 22.18.0 passed the offline frozen install and `pnpm check` with 73 tests. Drizzle generation found no schema drift after migration 0004. All four suites passed via `pnpm exec tsx --test --test-concurrency=2 tests/*.integration.ts` with temporary Docker storage and Chrome. Vite reported an expected socket refusal during the deliberate authentication outage.

- **Access.** Four Chrome contexts registered independent accounts. The [workspace suite](tests/workspaces.integration.ts) exercised owner, editor, commenter and viewer access, denied cross-board reads, rejected last-owner demotion and confirmed login after transferring the only owned board.
- **Sharing.** Tested signup through a link, duplicate membership, spent and expired links, competition between acceptance and revocation, and owner-only role controls. Inspected the desktop dashboard and phone-width Share dialog and revoked an invitation from the browser.
- **Collaboration.** The downgraded browser stayed connected and received the owner's next edit. A denied HTTP write and an edit from the original socket left the revision unchanged. A disconnected editor retained an unsent text draft after reconnecting as a viewer. All four accounts saw the same text after sync restarted.
- **Sessions.** Refresh reopened the active board. Expired and revoked sessions returned to sign-in. A mismatched restore origin returned 403.
- **Scope.** Only the workspace creator adds boards. Single-use invitations expire after seven days. Revocation covers pending invitations. Accepted members can change roles through an owner. Commenters have read access until discussions are implemented. Draft recovery remains limited to an open tab. Hosted checks remain pending.

## Phase 6 review and verification · 27 December 2026

Local changes after `fa1d2ec` on Node 20.19.0. `pnpm check` passed formatting, lint, dependency boundaries, builds, strict types and 79 tests. All five integration suites passed locally across runs with temporary Docker storage and Chrome. In the final `pnpm exec tsx --test --test-concurrency=2 tests/*.integration.ts` run, storage, authentication, workspaces and [canvas](tests/canvas.integration.ts) passed. The board suite timed out starting the web process. It passed in isolation with `pnpm exec tsx --test tests/board.integration.ts`.

- **Geometry.** A 60-pixel drag at 200% produced 30 board units. A viewer received the resized note. Reopening at 100% matched the stored position and dimensions. Moving and resizing again at 80% preserved the opposite corner. Two notes at identical coordinates remained reachable by cycling the stack. A group nudge appeared after reloading the independent viewer.
- **Access.** Viewer navigation, pointer dragging and arrow keys left stored geometry intact. Selection stayed local. Chrome exercised wheel and touch zoom, hand and Space panning, Fit, text focus, Escape and selection by rectangle and pointer cancellation during a group drag. Existing browser tests covered offline convergence, sync restart and role changes.
- **Review.** Medium severity. Scrolling the wheel while dragging could change the scale used to display a pending move. Wheel zoom now pauses until pointer release. The regression drags at 200%, scrolls and cancels, then compares width. Low severity. Fit can put distant notes below 10% zoom. A fixed 10% lower bound made the first zoom step jump. The lower bound now accounts for the current scale. The geometry test checks the first step from a board spanning both coordinate limits.
- **Test environment.** The sandbox blocked the runner socket. Ran the integration suites with local Docker access. One extra simultaneous storage fixture exhausted Docker network pools. Retrying after teardown succeeded. Initial browser assertions assumed exact fractional CSS pixels and identical footer heights for both roles. The test now allows 0.01 pixel in pan distances, centres against each viewport and compares stored geometry exactly.
- **Scope.** The existing DOM text editor preserves native selection and Yjs anchors. Camera and selection use React state. Group movement issues one update per affected sticky. Personal undo belongs to Phase 7 and the 2,000-object benchmark belongs to Phase 12. Deployment and live checks remain open.

## Phase 7 review and verification · 27 December 2026

Local changes after `78306ac` on Node 20.19.0. `pnpm check` passed formatting, lint, dependency boundaries, production builds, strict types and 91 tests. All six integration suites passed together via `pnpm exec tsx --test --test-concurrency=1 tests/*.integration.ts` with disposable Docker storage and Chrome. Hosted checks, deployment and live evaluation remain open.

- **Drawing.** The [browser test](tests/drawing.integration.ts) created and reopened all six types. It edited sticky and standalone text, used the rectangle shortcut, resized a rectangle and an ellipse, linked them and moved the rectangle inside a frame. The line followed the shape, the viewer had no drawing controls and a dangling endpoint returned HTTP 400 without a write.
- **Collaboration.** The owner moved a frame 45 units right and 38 down while an independent editor was offline. After the editor rejoined, one undo restored the frame, its contents and the connector while retaining the editor’s label. Redo and both reloads preserved the label. Creation undo and redo also preserved identity.
- **Review.** Medium severity. A connector close to horizontal produced a smaller projected height than the stored input schema allows. The response schema now permits zero through the board span for attached lines. A frame title intercepted its central grip. Narrowing the title restored dragging. At 200% zoom the floating toolbar intercepted the canvas test’s drag. Moving tools to the left on desktop restored that path. The account suite caught a changed rejection message. Restored the original message and reran the suite.
- **History.** Medium severity. A delayed creation confirmation could put a later edit below its own creation. The operation ID now enters the local history once, when the creating replica sees it in shared state. [Client tests](tests/board-client.test.ts) check both message orders and redo invalidation. Group validation and concurrent shared text are covered by [replica tests](packages/crdt/test/board.test.ts).
- **Scope.** Frame membership uses full containment at the start of a move. Connector attachment uses two endpoint IDs. History belongs to the current board tab and resets on reload or loss of edit access. Creation undo hides the object and its dependent lines until redo. Shared AI undo and persistent offline recovery remain separate work.

## Phase 7 pre-commit review · 27 December 2026

Reviewed the working tree after `78306ac` against the six drawing tasks. The review covered creation and retry order, server checks, socket validation, frame moves, connector projection and per-editor history.

- **High severity · Undo order.** Move A, create B and move B. Have another editor overwrite B’s position. A single undo reverted the older move of A from 42 to 10. Yjs skipped the superseded move of B and continued into A because the REST creation was recorded separately. The [replica](packages/crdt/src/board.ts) now offers Yjs one edit at a time. The [local history](apps/web/src/board/history.ts) decides which board action comes next. The [regression](tests/board-client.test.ts) checks that undo hides B first, the next undo restores A and both redos keep the other editor’s position of 85.
- **Local checks.** The regression failed on the original implementation and again against the stale package build. After rebuilding the CRDT package, both focused suites passed with 26 tests. On Node 20.19.0, `pnpm check` passed with 92 tests, including strict type checks, formatting, lint, builds and dependency boundaries. All six suites passed in one serial run of `pnpm exec tsx --test --test-concurrency=1 tests/*.integration.ts` with disposable Docker storage and Chrome. This included the two-editor offline merge, drawing, reload, authentication, storage and role-change checks. Hosted verification remains pending.

## Phase 8 local engineering and review · 27 December 2026

Working tree after `71a06a8` on Node 20.19.0, disposable Docker storage, Chrome and local PostgreSQL. The API and sync services used the normal board writer. No public endpoint was created. The owner chose local-only verification.

`pnpm check` passed formatting, lint, dependency boundaries, production builds, strict type checks and 94 tests. All eight integration suites passed together with `pnpm exec tsx --test --test-concurrency=1 tests/*.integration.ts`. These covered accounts, board sync, canvas, drawing, evaluation, storage, local TLS and workspaces.

- **Contract and permissions.** The [evaluation suite](tests/evaluation.integration.ts) compared two isolated boards, all four role credentials, disabled mode, all six object types and partial changes. Concurrent API updates reached the open owner and viewer. Both reconnected and reopened views matched stored state. Wrong credentials, cross-board requests, spoofed cursor names, malformed hooks and viewer or commenter writes were denied.
- **Presence.** Server-authenticated display names use connection IDs. The test checked a named cursor under independent zoom, board isolation, disconnect removal, reconnection and revocation while idle. The heartbeat rechecks current access every three seconds for presence subscribers. Cursor movement stays outside the writer log.
- **Local load evidence.** Six Chrome processes with two evaluation write identities and 11 separate signed-in writers in isolated contexts each inserted one unique tag into the same sticky. Independent browser writes overlapped REST creates and patches. Browser replicas and the reopened viewer matched GET. The [test](tests/evaluation.integration.ts) prints join, independent edits, same-object edits and reopen milliseconds. These samples exclude the 2,000-object benchmark.
- **Proxy and TLS.** The local proxy fixture exercised IP separation, rejection of forged forwarding headers with trust disabled, 429 at request 21 and successful reset after one minute on both account routes. A [loopback TLS relay](tests/tls.integration.ts) verified the secure HttpOnly cookie, refresh, WSS editing, reload and logout with a temporary self-signed certificate. The public certificate chain and proxy remain unverified.
- **Review.** The initial contract test could count repeated credentials as separate editors. The larger run now provisions 11 distinct accounts, accepts individual editor links and checks membership. The first strict build found a stale pointer timer field after coalescing moves. Removed it and reran the checks.

One local run on small boards produced the following timings in milliseconds. The edit columns measure time through convergence checks for each batch.

| Concurrent participants | Slowest join | Independent edits with REST | Same sticky | Viewer reopen |
| --- | --- | --- | --- | --- |
| 6 Chrome processes, 2 writer identities | 1,011 | 448 | 181 | 333 |
| 11 contexts in one Chrome process, 11 writer identities | 1,892 | 1,308 | 416 | 286 |

## Phase 9 offline and history · 27 December 2026

Local working tree after `71a06a8` with Phase 8 changes present. Tests used Node v20.19.0, Chrome, loopback servers and disposable Docker services. Migration 0005 ran on temporary databases. Each fixture ran the migration command twice.

- **Offline recovery.** Two accounts went offline, typed at opposite ends of one sticky and reloaded both tabs. Reconnecting the owner first and then the editor first produced exactly one prefix and suffix per round. The workspace test confirmed that an editor returning as a viewer could recover the unsent draft. The browser stores changes to existing objects. New objects require a connection. Reload recovery uses a previously opened board in the same tab.
- **Versions.** The [history test](tests/history.integration.ts) saved and previewed a version in Chrome. An editor received 403 on restore. A cross-board preview returned 404. The owner restored the saved text and a creation from generation 1 returned 409. The editor’s older draft stayed separate after reconnect and reload. The previous canvas appeared in **Before restore**. Generation 2 and the restored text survived a sync restart.
- **Storage.** The [recovery regression](apps/sync/test/recovery.ts) compared the reopened board with full replay of 70 operations after restarting PostgreSQL. Checkpoint 64 plus six updates matched. Retrying the compacted creation left the head at 70. An invalid checksum on 64 selected checkpoint 32 and 38 subsequent changes. A concurrent checkpoint through 68 retained updates 69, 70 and 71. Two writers preserved independent coordinates after head refresh. Increasing the fence retired the stale writer and the rejected patch stayed absent.
- **Corrections.** The first offline reload showed a blank page because Vite’s cached scripts varied by request headers. The service worker now ignores that variation for cached shell assets on network failure. The first build found a missing storage error mapping. Strict types also identified an IndexedDB buffer mismatch. Added the mapping and an explicit snapshot byte copy.
- **Checks.** `pnpm check` passed formatting, lint, dependency rules, builds, strict types and 94 tests. All nine local suites passed in a serial run of `pnpm exec tsx --test --test-concurrency=1 tests/*.integration.ts`. After adding the database restart, concurrent compaction and generation header tests and refining the service worker, reran `pnpm check` and the history, board and workspace suites successfully. The browser tests used Vite on loopback. The production bundle built locally.

## Phase 8 and 9 review · 27 December 2026

Reviewed and committed the local collaboration and recovery work as `0371457`. The review removed a second `TRUSTED_PROXIES` setting from the environment template. The staged diff and formatting checks passed.

## Phase 10 comments and mentions · 27 December 2026

Local work after `0371457` using Node v20.19.0, Chrome, loopback servers and disposable Docker storage. Migration 0006 ran twice on the test projects. `pnpm db:generate` found no schema drift. Hosted verification remains paused.

- **Object anchors.** The [discussion suite](tests/discussion.integration.ts) attached two threads to one note. The owner moved it before opening the notification. The notification opened the correct discussion and the pin remained clickable. A restore removed the second object. The commenter replied to its detached thread and the discussion survived a sync restart. Restoring the same object reattached the original pin. The final REST object matched the original ID and text with only the owner's position change.
- **Roles.** Independent owner, editor, commenter, viewer and outsider contexts exercised the HTTP and browser flows. The commenter posted, replied and mentioned a teammate while an attempted movement returned 403. The editor replied. The viewer read the thread without a composer and both write routes denied the viewer. Invalid anchors, forged authors, foreign mentions and cross-board requests failed. Removing the commenter’s grant in the disposable database blocked reading and posting. The inbox became empty and read acknowledgement returned 404.
- **Delivery.** Concurrent duplicate starts and replies each yielded one post and one alert per selected recipient. A conflicting retry returned 409. The owner followed an alert from the board and another from the workspace dashboard. Chrome highlighted the exact reply. The inbox retained the read state. Browser polling uses a five-second interval between requests.
- **Review.** The first checks encountered a missing navigation step in the test and a text assertion that could match the unsent composer. Added explicit navigation and waited for a persisted article. A global page header style also positioned thread headers over the canvas. Scoped the layout override to the discussion panel and verified drawing controls while reviewing the thread. The expanded five-account scenario passed.
- **Checks.** `pnpm check` passed formatting, lint, dependency rules, builds, strict types and all 97 unit tests. The new [schema tests](tests/discussion.test.ts) cover normalization, duplicate recipients, malformed text and spoofed fields. All 10 suites passed in a single local run of `pnpm exec tsx --test --test-concurrency=1 tests/*.integration.ts` in 254 seconds. The discussion run took 25 seconds. Docker fixtures migrated and seeded isolated databases. Deployment and public proxy checks remain pending.

## Phase 11 AI facilitator · 27 December 2026

Local work after `2b51e3e` with Node 20, Chrome, loopback servers and disposable PostgreSQL and Redis instances. The worker loaded the ignored local credential. Migration 0007 ran on temporary databases. `pnpm db:generate` reported no schema drift.

- **Real provider.** The [opt-in browser test](docs/TESTING.md#ai-facilitator) ran with Groq and `openai/gpt-oss-20b` using synthetic material. It grouped six of eight stickies into two frames, built a connected URL shortener diagram and summarized a PostgreSQL decision and extracted the test task. Each action advanced the board head once. A second editor reloaded and reversed each result while a viewer observed. All eight original objects matched after each undo. A repeated undo kept the same head. Commenters and viewers received 403 on submission and reversal.
- **Recovery.** The [fixture run](tests/ai.integration.ts) restarted the worker and sync after a commit. Replay skipped inference and left one durable change. A moved node kept its connector attached. Undo returned 409 after a later label change and preserved the edit. Malformed output failed validation. A simulated timeout recovered on retry. Cancellation, revoked access, changed source text and version restore prevented late writes.
- **Corrections.** The first browser check tried to select notes underneath the open panel. The test now selects them before opening it and matches the submission POST explicitly so a polling response cannot satisfy the wait. A strict type check found incompatible source and built copies of the board class. Moving the layout regression into the sync workspace resolved the import mismatch.
- **Checks.** `pnpm check` passed formatting, lint, module boundaries, builds, strict types and 102 tests. All 11 suites passed in 442 seconds with `pnpm exec tsx --test --test-concurrency=1 tests/*.integration.ts` using the deterministic adapter for AI. The separate real-provider browser run passed in about 30 seconds. Hosted acceptance awaits publication.

## Phase 12 Performance · 27 December 2026

Local comparison on the Phase 11 working tree after `2b51e3e`. Production web bundle via Vite preview, API and sync on loopback, disposable PostgreSQL and Redis, no network or CPU throttling. Headless Chrome 159, 1,440 × 900 CSS pixels, 11th Gen Intel(R) Core(TM) i5-1135G7 @ 2.40GHz, Node 20.19.0. One authenticated context at a time for loads and panning, two contexts for synchronization. The [fixture and protocol](docs/TESTING.md#measurement-protocol) specify the six object counts and fixed route.

| Opening in ms | Trial 1 | Trial 2 | Trial 3 | Trial 4 | Trial 5 | p50 | p95 | ≥2,000 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Before · cold | 555 | 393 | 413 | 388 | 394 | 394 | 555 | 0 |
| Before · warm | 413 | 376 | 397 | 503 | 504 | 413 | 504 | 0 |
| After · cold | 396 | 249 | 252 | 261 | 247 | 252 | 396 | 0 |
| After · warm | 223 | 207 | 204 | 210 | 212 | 210 | 223 | 0 |

| Pan interval in ms | p50 | p95 | Maximum | Gaps over 50 ms | Changes | Route |
| --- | --- | --- | --- | --- | --- | --- |
| Before | 16.7 | 33.8 | 47.6 | 0 | 240 | 5,133 ms |
| After | 16.7 | 17.0 | 34.0 | 0 | 240 | 4,050 ms |

- **Profile.** The state message carried about 499,000 characters for a 374 KB checkpoint. Cold median socket-open to state receipt was 16 ms before and 14 ms after. Synchronous state processing took 87 ms before and 88 ms after. The time from processed state to painted viewport fell from 178 to 24 ms. The document still holds all 2,000 objects.
- **Rendering.** The initial scene mounted 48 objects, down from 2,000. [Viewport filtering](apps/web/src/board/canvas.tsx) uses the measured canvas size, zoom and a 144-pixel margin. It keeps selected objects mounted, projects connectors against both endpoints and uses the full board order for note colours. All objects appear together when fitting the board. The longest observed pan interval was 34 ms after the change. These are local animation-frame samples.
- **Corrections.** The first timing script failed because a browser callback referenced a TypeScript runtime helper. The first complete run reused the same browser document for warm samples. Excluded those results, forced a reload and reran both configurations. The [benchmark](tests/performance.integration.ts) now checks for a fresh painted document, a distant object entering and leaving the scene, shared movement, peer text, selection and all 2,000 objects after Fit. The AI browser check fits generated results before counting them because new frames can be outside the initial viewport.
- **Checks.** `pnpm check` passed formatting, linting, dependency rules, strict type checks, builds and 103 unit tests. The production benchmark passed. All six serial browser regressions passed in 132 seconds with `pnpm exec tsx --test --test-concurrency=1 tests/{ai,board,canvas,discussion,drawing,history}.integration.ts`. These covered deterministic AI actions, shared editing, gestures, object threads, drawing, offline recovery and history. Public load, panning and collaboration measurements await publication.

## Phase 14 local verification

27 December 2026 · Clean local checkout of `e3fdd6f`, Node 20.19.0, pnpm 10.33.4, Chrome 159, disposable PostgreSQL 16 and Redis 7 on loopback. The clean copy used the frozen lockfile, an offline package cache and synthetic accounts. `pnpm install --offline --frozen-lockfile` succeeded. pnpm reported a skipped optional native MessagePack build. `pnpm check` passed formatting, linting, dependency checks, production builds, strict TypeScript and 103 unit tests in 13 files. All 12 suites passed in 323 seconds with `pnpm exec tsx --test --test-concurrency=1 tests/*.integration.ts`. The browser scenarios used the deterministic model adapter in this run. After review, the local working tree passed `pnpm check` again. The AI and history suites were rerun with the new worker and backup tests.

| [Acceptance case](docs/TESTING.md#acceptance-matrix) | Local observation |
| --- | --- |
| M1 | Registration, expired sessions, sign-out, share links, four roles, cross-board denials and live downgrade passed. Revoking edit rights during generation prevented late writes. |
| M2 | Six editable types, camera gestures, resizing, group moves, connector projection and personal undo/redo passed. Another user's label survived undo. |
| M3a | Six Chrome processes using two writable evaluator identities agreed with the REST state after concurrent edits. Presence, names and disconnect cleanup passed. |
| M3b | Eleven distinct signed-in editors in one browser process converged on the same object. A fresh view also matched. The shared edit took 796 ms through convergence. |
| M3c | Browser clients reloaded offline and merged in both reconnect orders. REST retries, stale writers and text selection passed. |
| M4 | Named versions, owner restore, stale drafts, restart, compaction, checkpoint fallback and full replay passed. See the separate database restore below. |
| M4 / G2 | The production bundle opened 2,000 objects in 471, 314, 295, 323 and 335 ms cold and 254, 274, 258, 259 and 228 ms warm. Median openings were 323 and 258 ms. The slowest was 471 ms. The 240 pan intervals had p50 16.7 ms, p95 20.1 ms and maximum 39.3 ms. Zero gaps exceeded 50 ms. Selection, two-client edits and Fit passed. |
| M5 | Anchored comments, replies, duplicate mentions, inbox navigation, detached threads, access removal and retry isolation passed. |
| M6a | Groq grouped the six selected stickies on an eight-sticky board into labelled themes. The two unselected notes retained their state. |
| M6b | The corrected Groq run created nine editable diagram objects with connected components. The deterministic check moved a component, checked its connector and preserved a later label change on undo conflict. |
| M6c | Groq summarised the fixture decision and extracted the stated integration test task. The validation tests rejected action quotes missing from the cited notes. |
| M6 shared | Three real actions on a disposable board each committed once and a reconnected editor reversed each one while a viewer watched. The fixture suite checked cancellation, retries, revocation, stale input, version restore, restart and conflicting edits. |

**Regression and retest.** The first real-provider run on the clean revision stopped at M6b with `INVALID_OUTPUT`. No provider content was recorded. A separate call on the synthetic prompt passed. The [worker](apps/worker/src/jobs.ts) now requeues an invalid first diagram once, checks permissions again and validates the next result. The [regression](tests/ai.integration.ts) simulated an out-of-bounds endpoint. One bad response followed by a valid one advanced the board once. Two bad responses failed with the board head unchanged. The updated deterministic suite passed. The separate opt-in Groq run passed all three actions and all three reversals in about 30 seconds. A retry may consume additional provider quota.

**Backup drill.** `pnpm exec tsx --test tests/history.integration.ts` passed on the local changes. The [storage fixture](tests/storage-fixture.ts) dumped and restored the disposable PostgreSQL database. The [writer recovery test](apps/sync/test/recovery.ts) reopened the copy at checkpoint 68 plus changes 69–71 and matched the full replica. Repeating the creation held the revision at 71. A new edit survived reopening the copy at 72 while the original stayed at 71. This drill checks logical database recovery. Hosted infrastructure recovery remains open.

**Release boundary.** The local evaluation session, object endpoints, HTTPS relay, secure cookie and WSS tests passed. A separate loopback smoke check on the clean revision built the web app with `EVAL_ENABLED=true` and started the API, sync service and worker in production mode with disposable storage. All three health endpoints responded. An owner created a sticky over REST, Chrome edited it using the editor session and a viewer GET returned the browser text. A targeted review of tracked history, current tracked files and the production web assets found zero matches for the checked private filenames and common credential patterns. Repeat the artifact review on the actual submission revision. Hosted CI, public repository eligibility, DNS, HTTPS, trusted proxy behaviour, evaluator access, hosted M1–M6 and portal confirmation remain unverified. The [walkthrough](docs/WALKTHROUGH.md) has code references and an agenda. A timed rehearsal is pending.

## Railway preparation · local only

27 December 2026 · Local working tree based on `e3fdd6f`, including the earlier uncommitted QA changes. The owner approved local preparation of a two-service package. Publication is paused. No Railway project, usage credit, domain, public repository change or portal submission was involved.

- **Storage and queue.** The existing PostgreSQL job table replaces BullMQ and Redis. The [listener](packages/database/src/ai-queue.ts) subscribes before each startup scan. The [worker](apps/worker/src/jobs.ts) sleeps between committed requests and retry or lease deadlines. The [sync consumer](apps/sync/src/ai-delivery.ts) wakes on validated results. Existing migration 0007 supplies the job table and dispatch index. No queue data migration is needed. Two PostgreSQL sessions remain open. Idle consumption and a sleeping host's wake time require hosted measurements.
- **Recovery review.** The first reconnect assertion expected a listener to follow a new Docker port after a forced container replacement. Kept the volume replacement check, then targeted the listener in its own disposable database. The corrected [storage scenario](tests/storage.integration.ts) observed no idle or rolled-back wake, one scan after commit and another after disconnect. [AI regression](tests/ai.integration.ts) checked a queued request committed with the worker stopped, an applying result committed with sync stopped, a single shared edit after restart, transient backoff, expiry checks and cancellation. Grouping, diagram and summary each reversed from a reconnected editor with independent observers.
- **Image.** The [Dockerfile](Dockerfile) builds the production shell, API, sync, worker, migrations and Caddy. The first package check found that the stripped proxy environment could not resolve the executable on PATH. The [launcher](scripts/railway.ts) now uses the absolute path and reports required process exits. `pnpm test:railway` passed with one CPU and a 512 MiB memory cap on the app, PostgreSQL 16 in a separate container and a loopback-only origin. Chrome observed an evaluator HTTP creation over WebSocket and a viewer read returned the subsequent browser edit. Account creation, reload and the intentional missing-key job response passed. The isolated image check used no model quota. A limited local scan found no matching private filenames outside dependencies, no key or database URL defaults and no matching credential patterns in the public bundle.
- **Local checks.** `pnpm check` passed formatting, lint, module boundaries, production builds, strict types and 103 unit tests. The serial run of `pnpm exec tsx --test --test-concurrency=1 tests/*.integration.ts` passed all 12 integration suites in 303 seconds on PostgreSQL alone. The two collaboration runs used six Chrome processes and eleven independent writer accounts. The browser and worker tests used synthetic data and a deterministic provider. [Railway settings and open checks](docs/DEPLOYMENT.md#railway-package) cover the actual trial, direct private database, health, HTTPS, WSS, Groq and evaluator configuration. The packaged version has no live acceptance evidence.

## Local typing check

Chrome showed Versions and Share disappearing and returning five times while typing “Start” on a sticky. The header now keeps both controls mounted while connected. Each edit still syncs immediately. The pending count appears after 500 ms of continuous saving. Offline and rejected states appear immediately.

The [workspace browser check](tests/workspace-browser.ts) verifies the first save label, mounted controls, typing focus and text after reload. The workspace, board and history suites passed in a temporary checkout with isolated PostgreSQL and Chrome. An extra run held the first edit for 1.4 seconds and verified the pending count, disabled Versions button and return to Live. The first test launch hit the running Vite server’s lock, so the isolated run used its own Vite directory.

The first web build caught an optional cache flag passed as undefined. After defaulting the flag to false, `pnpm check` passed with 103 unit tests and the workspace suite passed again. Local smoke checks briefly saw connection refusals while the development services restarted during builds. The final `pnpm smoke` passed for web, API, sync and worker.

## Local object size check

The screenshots leave object dimensions unspecified. Mirro accepts 1–2,000 units per input axis so small API objects can replicate through the same document. New drawings retain their defaults and 80-unit drag minimum. Resizing one axis preserves an existing smaller dimension on the other axis.

The first build caught an optional preview height. The renderer now falls back to the saved height. Local `pnpm check` passed with 104 unit tests. The canvas, drawing and [evaluation](tests/evaluation.integration.ts) suites passed in an isolated copy with Chrome and disposable PostgreSQL. Owner and viewer saw a 100 × 40 text box and its 64 × 32 resize. POST and PATCH rejected zero, negative and oversized input. Local `pnpm smoke` passed for all four services. Hosted verification is recorded below.

## Railway verification

27 December 2026 · Deployed `dffb3a6` from the public GitHub main branch to the [Railway app](https://mirro-production-7b29cc7e.up.railway.app) using an archive of tracked Docker inputs. One public app replica serves the web client, API, sync and worker. PostgreSQL uses a private address and persistent storage. The trial was active with no payment method. This upload deploys a specific revision. Future code changes require a new deployment.

- Anonymous HTTPS requests to `/`, `/health` and `/offline.js` returned 200. The initial startup probe retried while migration ran. Both services reached success. Chrome verified account creation, session recovery after reload, a saved edit and an editor invitation.
- The public evaluator returned one board and four role tokens. The six object types, concurrent creation and update, viewer and commenter write denial, cursor presence and reconnect passed. Two clients rendered a 100 × 40 text object and its 64 × 32 resize. Invalid dimensions returned 400.
- The [collaboration scenarios](tests/evaluation.integration.ts) converged across six Chrome processes with two writer identities and across eleven distinct writers in one process. The first local harness invocation missed the ID parser. Loading that import let both runs finish. The same-object checks took 952 ms and 1,104 ms respectively. These timings measure convergence.
- With synthetic content, Groq grouped notes, created a connected architecture diagram and produced a summary with action items. A second editor undid each action. Both windows and a fresh API read returned to the initial state every time.

## Submission documentation

27 December 2026 · Documentation for the Railway release. The submission form adds a repository checklist to the [brief](docs/REQUIREMENTS.md). The [README](README.md) now describes local setup, account registration, role logins, feature evidence and AI assistance. [ARCHITECTURE.md](ARCHITECTURE.md) explains deployed services, data ownership, edit recovery and shared undo.

In a clean Chrome profile, the README origin returned HTTP 200 and displayed registration. One fresh evaluator POST returned four tokens. Separate tabs joined as owner, editor, commenter and viewer. No test credentials are published. During a separate account rehearsal, the first script assumed registration opened a board. The app opened the dashboard. The next run verified invites and live typing but stopped on a text mismatch before reconnect. A rerun with explicit input values verified offline reload, merge with online edits, role changes, a denied viewer write, sign-out, password login and persistence in the saved board. The initial text discrepancy remains unexplained.

Local `pnpm check` passed with 104 unit tests, including strict type checks, lint and a production build.

## Next session

Prioritize the timed rehearsal and the remaining [mandatory QA and release checks](TASKS.md#phase-14-quality-assurance). Keep [Phase 13](TASKS.md#phase-13-additional-features) deferred until mandatory work is complete.

For future entries, include date, commit, environment, completed task, command or scenario, observed outcome, remaining issue and next step. Keep local and deployed evidence separate.

# Project status

**23 December 2026 · Phase 2.1 verified locally.** All five storage review findings have regression coverage. The web preview and service health endpoints remain unchanged. Board editing, CRDT sync, deployment and live evaluation are pending.

## Documentation review

| Batch | Files | Checked against the captures |
| --- | --- | --- |
| 1 | AGENTS, REQUIREMENTS, ARCHITECTURE, TECH_STACK | S1 round rules and service boundaries, S2 feature scope and S3 rubric. Technology choices are proposals. |
| 2 | DATABASE, API, CRDT, AI | S1 paths and JSON fields, S2 merge, persistence and AI requirements, S3 shared undo question. |
| 3 | UI_UX, TESTING, DEPLOYMENT, WALKTHROUGH | S1 live evaluation, S2 interactions and S3 test scenarios and walkthrough topics. |
| 4 | ROADMAP, TASKS, PROGRESS, README | S1 deadline and weighting, S2 required and optional work, S3 scoring and evidence. |

## Confirmed engineering standard

Use strict TypeScript throughout the application and tests. Follow the [modular coding conventions](AGENTS.md). All workspaces inherit the strict compiler settings. The GitHub Actions workflow is configured and its commands have run locally. No hosted CI run has been observed.

## Open decisions

- Confirm the portal deadline because the stated duration differs from the dates. Verify GitHub repository eligibility before publishing.
- Test whether the selected sync adapter can validate and durably record each update before publication. Confirm the browser access flow for evaluation if additional portal instructions appear.
- The proposed shared undo permits any current editor or owner to reverse a safe AI action. Read-only participants see the result. The screenshots do not settle later conflicting edits or grant viewers write access.
- Choose credentials, provider and host before the live AI test. Do not record secrets here.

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

## Next session

Start [Phase 3](TASKS.md#phase-3-crdt-foundation) with a Yjs sticky note. Use the storage transaction for authorized updates and compare two browsers and a REST caller across reconnect and restart. Add idempotent retry handling before relying on duplicate delivery.

For future entries, include date, commit, environment, completed task, command or scenario, observed outcome, remaining issue and next step. Keep local and deployed evidence separate.

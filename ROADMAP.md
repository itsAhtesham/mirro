# Mirro delivery roadmap

**Submission deadline · 27 December 2026, 11:59 PM IST.** The [brief](docs/REQUIREMENTS.md) also says “5 days” despite listing 21–27 December. Plan around the explicit deadline and verify the portal before submission.

Use this table to choose a phase. Each phase links to its checkboxes and acceptance criteria in [TASKS.md](TASKS.md). Dates are proposed targets in IST. Dependencies list direct prerequisites by phase number. Independent work can start once those prerequisites are met.

**Current priority.** [Phase 14](TASKS.md#phase-14-quality-assurance) and [Phase 15](TASKS.md#phase-15-release) take precedence over optional Phase 13 work. Complete hosted checks and rehearse the walkthrough before considering exports, templates or bonus features.

## Phase plan

| Phase | Target | Depends on | Evidence to finish |
| --- | --- | --- | --- |
| [0 · Planning](TASKS.md#phase-0-planning) | Dec 22 | None | The brief, scoring, service design and delivery sequence are documented. |
| [1 · Project setup](TASKS.md#phase-1-project-setup) | Dec 22 | 0 | A clean checkout builds all four apps and passes strict TypeScript and CI checks. |
| [2 · Database](TASKS.md#phase-2-database) | Dec 22 | 1 | Fresh migrations and seed data work. PostgreSQL survives restart and Redis accepts a test job. |
| [2.1 · Storage hardening](TASKS.md#phase-21-storage-hardening) | Dec 23 | 2 | Regression tests cover configuration, safe seeding, concurrent revocation, email normalization and typed storage failures. |
| [3 · CRDT foundation](TASKS.md#phase-3-crdt-foundation) | Dec 23 | 2.1 | Two browsers and REST agree after concurrent edits, reconnect and restart. A denied write changes nothing. |
| [3.1 · Collaboration hardening](TASKS.md#phase-31-collaboration-hardening) | Dec 23 | 3 | Merge long text, preserve selections, recover pending edits and retry creation without duplicates. |
| [4 · Authentication](TASKS.md#phase-4-authentication) | Dec 23 | 2 | A valid session opens both transports. Revoked credentials fail on HTTP and WebSocket. |
| [4.1 · Browser session recovery](TASKS.md#phase-41-browser-session-recovery) | Dec 23 | 4 | Expiry stops editing. Users can sign out during a sync outage or keep their pending work. |
| [5 · Workspaces](TASKS.md#phase-5-workspaces) | Dec 23 | 3, 4.1 | Workspace and board membership, share links and all four roles work on the server. |
| [6 · Canvas engine](TASKS.md#phase-6-canvas-engine) | Dec 23 | 3, 5 | Pan, zoom, selection, movement and resizing preserve board coordinates and access rules. |
| [7 · Drawing tools](TASKS.md#phase-7-drawing-tools) | Dec 23 | 6 | All six object types are editable. Personal undo and redo preserve another user's work. |
| [8 · Realtime collaboration](TASKS.md#phase-8-realtime-collaboration) | Dec 23 | 7 | The deployed evaluator routes and live canvas agree. Six browsers and 10+ editors pass separate runs. |
| [9 · Offline and history](TASKS.md#phase-9-offline-and-history) | Dec 24 | 8 | Offline changes merge. Compaction, restart and version restore preserve the expected board. |
| [10 · Comments](TASKS.md#phase-10-comments) | Dec 24 | 5, 7 | An authorized mention generates one notification that opens the correct object thread. |
| [11 · AI facilitator](TASKS.md#phase-11-ai-facilitator) | Dec 25 | 9 | All three AI actions show progress, sync and support shared undo with a real provider. |
| [12 · Performance](TASKS.md#phase-12-performance) | Dec 26 | 9 | A deployed 2,000-object board opens in under 2 seconds. Panning is measured separately. |
| [13 · Additional features](TASKS.md#phase-13-additional-features) | Dec 26 | 7, 10, 11, 12 | Verify each shipped export, template and bonus independently. Record deferred items. |
| [14 · Quality assurance](TASKS.md#phase-14-quality-assurance) | Dec 26 | 10, 11, 12 | A clean build and live regression run cover every mandatory feature and any shipped extras. |
| [15 · Release](TASKS.md#phase-15-release) | Dec 27 | 14 | The tested revision is live, the public repository is eligible, the walkthrough is rehearsed and submission is confirmed. |

## How to run a phase

1. Read [progress](PROGRESS.md), check dependencies and identify the first unchecked task. Use the [architecture](docs/ARCHITECTURE.md) and [coding conventions](AGENTS.md) to choose module boundaries.
2. Implement in small, testable steps. Run formatting, linting, strict type checks, build and relevant tests.
3. **Review the phase diff.** Check permissions, configuration, data integrity, concurrent operations, error handling and module boundaries. Record each finding with its severity and a reproducible example.
4. **Resolve findings and retest.** Add a regression check for each corrected failure. Rerun affected tests and the full workspace checks. Document the reason and follow-up phase for any deferred issue. Resolve critical regressions before advancing.
5. Compare results with the [verification plan](docs/TESTING.md) and the original brief. For collaboration, compare independent clients after reconnect.
6. Check off only verified tasks. Record the phase, revision, environment, commands, results and remaining issues in [progress](PROGRESS.md). Label local and deployed evidence separately. Update [walkthrough notes](docs/WALKTHROUGH.md) with the code path and trade-offs while they are fresh.

## Schedule and risk

- **Dec 22** — Test the shared write path before building the full canvas. Phase 3 uses isolated test identities so it can run before real authentication. Phase 4 can start once storage is available.
- **Dec 23–24** — Deploy early and run the evaluator contract against the live URL. Capture initial load and concurrency measurements for comparison in Phase 12. Resolve hosting and provider access ahead of live AI tests.
- **Dec 25–26** — Prioritize M1–M6, performance and engineering evidence. Phase 13 is optional and never blocks Phase 14. Keep deferred tasks unchecked. Test any optional work included in the release. Run tests throughout development and use Phase 14 for the full regression run.
- **Dec 27** — Reserve time for fixes, live retests and early submission. A mandatory feature counts only on the live link. The project and 20-minute AI walkthrough each carry 50% of the final assessment.

## Rubric coverage

| Evaluation area | Points | Primary phases |
| --- | ---: | --- |
| M1 · Auth and permissions | 10 | 4–5 |
| M2 · Canvas | 15 | 6–7 |
| M3 · Realtime sync and presence | 20 | 3, 8 |
| M3–M4 · Offline, reconnect and history | 12 | 9 |
| M4 and G2 · Performance | 8 | 12 |
| M5 · Comments | 5 | 10 |
| M6 · AI facilitator | 20 | 11 |
| Engineering | 10 | 1–2, 14–15 |
| Bonus · Any working live bonus feature | +30 | 13 |

The base rubric totals 100 points. G1 exports and templates sit in Phase 13. The portal lists one bonus row and gives no per-feature allocation.

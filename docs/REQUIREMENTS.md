# Mirro competition brief

India AI Open, Round 2 · Full Stack Developer · Scale

Build a realtime collaborative whiteboard with an AI facilitator for retrospectives, brainstorming and system design. Multiple people can edit an infinite canvas together and merge offline changes.

## Evidence and round rules

The three local captures are named `Screenshot from 2026-12-21 HH-MM-SS.png`. The times below identify them even when the personal screenshots are excluded from the public repository.

| Capture | Evidence |
| --- | --- |
| S1 · 19-03-29 | Round rules, overview, expected services and test hooks |
| S2 · 19-03-37 | Test and repository conditions, M1–M6, G1–G2 and bonus |
| S3 · 19-04-30 | Bonus, evaluation table and walkthrough prompts |
| Portal · Before you submit | Submission checklist, repository files, three-line field and locked links. |

- Solo, no teams. The displayed interval is 21 Dec, 12 AM to **Sun 27 Dec, 11:59 PM IST**. The capture date indicates 2026. S1 also says “5 days”, which conflicts with the interval. Use the explicit deadline for planning and check the portal for updates.
- Any stack and AI tools are allowed. Examples include Cursor, Claude Code, Copilot and v0. Understand every line shipped.
- Submit a working live link and a **public GitHub repository created after the brief unlocks**. The sidebar's “Test submitted” does not establish that the Round 2 project was submitted.
- Each requirement scores independently. Mandatory items count only when working on the live link.
- The live project contributes **50%** and a **20-minute AI walkthrough** of the code contributes **50%**. Ranking is within level.

## Submission checklist · portal

The submission form says the links lock on submission. The AI interview starts from the three-line description (600-character field limit). The portal requires:

- A public repository created after the brief unlocked. No secrets in the repository or its history.
- A live link working in an incognito window.
- [README.md](../README.md) with setup, `.env.example`, test logins, feature status and an AI usage log.
- [ARCHITECTURE.md](../ARCHITECTURE.md) with diagram, data model and trade-offs.
- Exact required endpoints and tool names.

The author must confirm the repository is public, both documents are present, and they built the solution themselves and understand every line.

## Expected architecture and automated tests · S1–S2

Provide a web canvas, realtime CRDT sync server (Yjs or Automerge are acceptable), persistence with snapshots and incremental updates, an API for auth, workspaces and permissions, and an asynchronous AI worker.

Keep these hooks exact and enable them with an environment flag on the deployment. The evaluator calls them concurrently as many users and opens the same board in several browsers. API mutations must go through the canvas CRDT so open browsers see them live.

| Method | Path | Contract |
| --- | --- | --- |
| POST | `/api/eval/session` | Create a board with four users. Return `board_id`, `owner_token`, `editor_token`, `commenter_token`, `viewer_token`. |
| GET | `/api/boards/{board_id}/objects` | Return an `objects` array. Each object includes `id`, `type`, `x`, `y`, `w`, `h`, `text`. Extra fields are possible. |
| POST | `/api/boards/{board_id}/objects` | Create one object from `type`, `x`, `y`, `w`, `h`, `text`. Return `id`. |
| PATCH | `/api/boards/{board_id}/objects/{id}` | Update fields. The response body is unspecified. |

Use `Authorization: Bearer <token>` for board calls. Valid types are `sticky`, `rect`, `ellipse`, `text`, `connector`, `frame`. S1 gives no initial session credential, error format or flag name.

## Mandatory features · S2

| ID | Required behaviour |
| --- | --- |
| M1 | Authentication, workspaces, boards and share links. Enforce owner, editor, commenter and viewer roles server-side. |
| M2 | Infinite pan and zoom. Shapes, sticky notes, text, connectors and frames. Select, move and resize. Per-user undo and redo. |
| M3 | CRDT sync, live cursors and names. Support 10+ concurrent editors without conflicts. Merge offline edits on reconnect. |
| M4 | Compact snapshots and maintain restorable version history. A 2,000-object board loads in under 2 seconds. |
| M5 | Comments and mentions on objects with notifications. The rubric also calls for threads. |
| M6a | Cluster selected sticky notes into labelled themes on the canvas. |
| M6b | Turn text such as “draw the architecture of a URL shortener” into editable shapes and connectors. |
| M6c | Summarise the board and include action items. |
| M6 shared | Run all three features asynchronously with progress. Apply the result as a normal CRDT edit, synced to everyone and undoable. The walkthrough asks about undo for everyone. |

## Good to have and bonus · S2–S3

- G1 covers PNG, SVG and PDF export plus retrospective and user journey templates.
- G2 covers smooth panning with 2,000 objects. Smoothness also appears in the performance rubric.
- Bonus options are voice to sticky notes, AI system design critique that leaves comments, and realtime collaboration across two server instances using Redis Pub/Sub.

## Project rubric · S3

| Area | What evaluators look for | Points |
| --- | --- | ---: |
| Auth and permissions | Server-side role enforcement | 10 |
| Canvas | Complete and reliable tools | 15 |
| Realtime sync and presence | Six browsers editing at once with no lost edits | 20 |
| Offline, reconnect, history | Offline merge and working restore | 12 |
| Performance | Load time and smoothness at 2,000 objects | 8 |
| Comments | Threads, mentions and notifications | 5 |
| AI facilitator | All three features synced and undoable | 20 |
| Engineering | Tests, deployment and documentation | 10 |
| Bonus | Any bonus feature working live | +30 |

The base rows total 100. The table shows a single +30 bonus row. It does not explain partial credit or how bonus points affect the final weighting. The six-browser test and the 10+ editor requirement are separate checks.

The walkthrough explicitly covers conflict resolution in the CRDT, storage of snapshots and updates, and how an AI edit stays undoable for everyone.

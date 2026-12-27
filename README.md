# Mirro

[**Open the live whiteboard**](https://mirro-production-7b29cc7e.up.railway.app/) · [Architecture and data model](ARCHITECTURE.md) · [Test logins](#test-logins) · [Feature status](#feature-status) · [AI usage log](#ai-usage-log)

Mirro is a shared whiteboard for team retrospectives, brainstorming and system design. Try editing a sticky note in two windows, take one window offline, and reconnect to see the edits merge. You can also turn a prompt into an editable diagram and let a teammate undo it.

## Test logins

**Full app.** Open the [live app](https://mirro-production-7b29cc7e.up.railway.app/) in a private browser window.

1. Choose **Create account**. Enter a display name, an unused email address and a unique password (15–128 characters). For a test email, replace `<id>` in `reviewer-<id>@example.com` with a random string.
2. Select **New workspace**, enter a name and click **Create workspace**. Click **New board**, enter a title and choose **Create board**.
3. Click **Sticky note** and type a few words. Wait for **Live** before signing out. Sign back in with the same email and password and reopen the board to check that the note was saved.

Use regular accounts to test workspaces, invitations, discussions, versions and AI. For the automated board tests, get fresh logins with the command below.

**Two-person test.** As the owner, open **Share**, choose **editor** and click **Create link**. Copy the single-use invitation to a separate browser profile. Register a second account and accept the invitation. Edit the same note in both windows. Change the editor to **viewer** and confirm that updates continue while editing is disabled.

**Automated evaluation.** The live app has `EVAL_ENABLED=true`. This command creates an isolated board and four one-hour logins.

```sh
curl -fsS -X POST https://mirro-production-7b29cc7e.up.railway.app/api/eval/session
```

Replace `<board_id>` in `https://mirro-production-7b29cc7e.up.railway.app/#eval/<board_id>` with the returned `board_id`. Paste the desired role token into **Board token** and click **Join board**. Repeat in a separate tab using another role. Treat the response as private. Only the board ID goes in the link.

| Test login | What to try |
| --- | --- |
| `owner_token` | Create a sticky and watch it appear in every tab. |
| `editor_token` | Move the sticky and change its text. |
| `commenter_token` | Read shapes without edit access. For threaded comments, invite a regular account with the commenter role. |
| `viewer_token` | Follow the changes with read-only access. |

Use `Authorization: Bearer <token>` for board calls. The [API contract](docs/API.md) covers permissions and responses. The six object types are `sticky`, `rect`, `ellipse`, `text`, `connector`, `frame`.

```text
POST /api/eval/session
GET /api/boards/{board_id}/objects
POST /api/boards/{board_id}/objects
PATCH /api/boards/{board_id}/objects/{id}
```

## Feature status

The [local checks](PROGRESS.md#phase-14-local-verification) cover M1–M6. The [Railway verification](PROGRESS.md#railway-verification) records the hosted checks separately.

| Requirement | What works | Evidence and limits |
| --- | --- | --- |
| M1 · Access | Accounts, workspaces, boards, invites and four server-enforced roles | Live signup, invitation, permission changes and sign-in after logout passed. |
| M2 · Canvas | Pan, zoom, stickies, shapes, text, connectors, frames, select, move, resize, personal undo and redo | Creation and updates passed live for all six types. A small text box also resized live. [Canvas tests](tests/canvas.integration.ts) exercise gestures locally. |
| M3 · Collaboration | Yjs synchronization, named cursors, offline edits and reconnect | Six browsers and a separate run with 11 writers converged live. Existing objects support offline editing. Creation needs a connection. |
| M4 · History | Snapshots, incremental updates, named versions and owner restore | Local restore tests passed. The 2,000-object load passed locally. The hosted benchmark is pending. |
| M5 · Discussion | Object threads, replies, mentions and inbox notifications | [Browser tests](tests/discussion.integration.ts) passed locally. Hosted verification is pending. |
| M6 · AI | Sticky grouping, editable diagrams and board summaries with action items | All three completed on Railway with Groq. A second editor undid each result. |
Viewport filtering and panning have a [local benchmark](tests/performance.integration.ts). Exports, templates, voice input, AI critique and multi-server sync are deferred. See [the checklist](TASKS.md) for remaining work.

## Run locally

Use Node.js 22.18.0 and pnpm 10.33.4 with Docker Compose. Run these commands from the repository root. See [`.env.example`](.env.example) for all configuration options and [database setup](#optional-local-storage) for an existing installation.

```sh
pnpm install --frozen-lockfile
cp -n .env.example .env
# Edit .env now. Set POSTGRES_PASSWORD and leave DATABASE_URL empty for local Compose.
pnpm infra:up
pnpm db:migrate
pnpm dev:auth
```

Open [the local app](http://localhost:5173) and follow [Test logins](#test-logins). For local judge sessions, start with `EVAL_ENABLED=true pnpm dev:auth` and use `http://localhost:5173` instead of the public origin. To test model calls locally, follow [AI facilitator](#ai-facilitator). A key is only needed for the AI actions.

### Preview without a database

`pnpm dev` starts a static preview and service health endpoints. Run `pnpm smoke` in a second terminal. Stop the preview with Ctrl+C before starting account mode.

| Component | Local endpoint | Current responsibility |
| --- | --- | --- |
| apps/web | http://localhost:5173 | Preview, account screens or shared demo |
| apps/api | http://127.0.0.1:4100/health | Sessions, workspaces, invitations and board REST forwarding |
| apps/sync | http://127.0.0.1:4101/health | Session checks and Yjs board writers |
| apps/worker | http://127.0.0.1:4102/health | Worker process health |

### Account sessions

Sessions last one hour. Refreshing restores a valid session and reopens the selected board. Edits to existing objects can survive a same-tab offline reload. **Sign out** revokes that session. Separate logins stay active. Run `pnpm test:auth` with Docker Compose and Chrome for an isolated [authentication test](docs/TESTING.md#authentication).

### Share a board with another account

1. In account mode, select **New workspace** and create a board. The workspace creator can add boards. Guests see only boards they have joined.
2. Open **Share**, choose editor, commenter or viewer and click **Create link**. Copy the invitation before closing the dialog. Each link works once and expires in seven days. Revoke unused invitations from the same dialog.
3. Open the link in a separate browser profile. Sign in or register, then accept. Both profiles should see the same sticky edits.
4. As owner, refresh the sharing list and change the editor to viewer. The other browser keeps receiving edits and loses editing controls. Commenters can add and reply to threads on existing objects. Viewers can read discussions.

Run `pnpm test:workspaces` for the [four-account check](docs/TESTING.md#workspaces-and-sharing) against disposable local storage.

### Try the shared board

Complete [local storage setup](#optional-local-storage), including migrations and seeding. Stop any existing preview and run `pnpm dev:board`. This enables `MIRRO_DEMO=true` for one seeded board. Keep it on your machine. Anyone with access to the demo can select the owner role.

1. Open the [owner](http://localhost:5173/) and [editor](http://localhost:5173/?role=editor) in separate browser windows. Use the [viewer](http://localhost:5173/?role=viewer) to check read-only access.
2. Click **Sticky note** as owner. Drag its top edge or focus the handle and use arrow keys. Type in the same note as editor.
3. Go offline in the editor tab and edit an existing note. Wait for **Saved on this device** and reload the same tab. Change the note in the owner tab and reconnect the editor. **Live** with no pending edits means the server acknowledged the queue. Creating new objects requires a connection.

If creation is unconfirmed, choose **Retry note** in the same tab. Mirro reuses the original request even if the note already appeared. Concurrent edits can take a note beyond the 4,096-unit input limit. Both edits remain visible. Shorten the note to resume typing.

Run `pnpm test:board` with Docker Compose and Google Chrome installed for the [isolated browser test](docs/TESTING.md#board-integration). It creates its own database and needs no local credentials.

### Draw on the board

Choose a drawing tool and click or drag on the canvas. Click the two shapes you want to connect. Drag a frame around objects, then drag its top grip to move the contents. Hold Space to pan. Use Ctrl/Cmd+Z to undo and Ctrl/Cmd+Shift+Z to redo while the board has focus. See the [keyboard shortcuts](docs/UI_UX.md).

### Checks

Run `pnpm check` for formatting, linting, dependency rules, the production build, strict type checks and Vitest. Individual commands are `pnpm format:check`, `pnpm lint`, `pnpm build`, `pnpm typecheck` and `pnpm test`. Run `pnpm format` to apply Prettier to code and configuration.

For the [mandatory regression run](docs/TESTING.md#mandatory-regression-run), install Docker Compose, Chrome and OpenSSL. After `pnpm check`, run `pnpm exec tsx --test --test-concurrency=1 tests/*.integration.ts`. The suites create disposable storage and use a synthetic AI provider. See the [Groq instructions](docs/TESTING.md#ai-facilitator) to repeat the three AI actions with a real model.

### Offline reload and versions

Apply the latest local migrations with `pnpm db:migrate` before starting account mode. Open the board online first using Chrome on localhost. IndexedDB retains the current canvas and pending changes to existing objects in that tab. Offline reload requires the service worker and a cached application shell. Keep the tab open if local storage is unavailable. On reconnect the app restores the session and checks board access before sending pending work.

Choose **Versions** on an account board to inspect saved objects. Owners and editors can name a version. An owner can restore it after confirmation. Look for **Before restore** to recover the previous canvas. A stale tab can copy a draft or download its object data after reconnect. Run `pnpm test:history` for the [recovery checks](docs/TESTING.md#offline-and-history).

### Comments and mentions

Apply all migrations with `pnpm db:migrate` to your local database, then run `pnpm dev:auth`. Open an account board in two independent browser profiles. Invite the second user as a commenter. Choose **Comments → New thread**, click an object and post a comment. Open its numbered pin to reply. A commenter can discuss the object while its drawing controls remain read-only.

Type `@` and select a board member from the list. The selected chip identifies the notification recipient. Choose **Notifications** on the board or workspace dashboard to open the referenced comment. Threads and inbox entries refresh about every five seconds while connected. To try recovery, restore a version from before the object existed. Find the conversation under **Object removed**. Restoring the same object ID brings the pin back.

Run `pnpm test:discussion` for the [role and notification checks](docs/TESTING.md#comments-and-mentions).

### AI facilitator

Use account mode with local PostgreSQL. The ignored root `.env` needs `AI_PROVIDER=groq`, `AI_MODEL=openai/gpt-oss-20b` and `AI_API_KEY` from [Groq Console](https://console.groq.com/keys). Keep Groq credentials on the server. On your local database run

```sh
pnpm infra:up
pnpm db:migrate
pnpm dev:auth
```

The facilitator opens from the canvas. On a board where you are an owner or editor, try the following.

- Shift-click two or more sticky notes and choose **Group stickies**. The original notes move into labelled frames. Other stickies remain in place.
- Enter “Draw the architecture of a URL shortener” in **Architecture prompt**. Choose **Draw diagram** and **Show result**. Move a component and edit its label.
- Write down a decision and a next step, then choose **Summarize board**. Check the editable summary and action items against the source notes.

The worker sends selected text, diagram prompts or board text to Groq when requested. Shared actions survive reload. A different editor can select **Undo AI action**. If the result has conflicting edits, review those objects before making a correction. See the [design](docs/AI.md) and [offline fixtures and opt-in real-provider check](docs/TESTING.md#ai-facilitator).

### Optional local storage

For a disposable test, run `pnpm test:storage` with Docker Compose available. It uses a fresh database, replaces the PostgreSQL container to verify persistence and removes its own volumes afterward. No local credentials are required.

For persistent development data, copy `.env.example` to the ignored root `.env` file and set a unique local password. Keep the single quotes so Docker Compose and Node.js read dollar signs literally. For example, `POSTGRES_PASSWORD='demo$MIRRO_UNSET_EXAMPLE'` preserves the whole value. Replace the example before starting PostgreSQL.

Leave `DATABASE_URL` unset or empty in both your shell and the file for local Compose. An explicit URL takes precedence. Check the target before migrating, since migrations can run against remote databases.

```sh
pnpm infra:up
pnpm db:migrate
pnpm db:seed
```

PostgreSQL listens on loopback port 55432 by default. The database and username are both `mirro`. Seeding creates two separate demo workspaces with one board and four passwordless fixture accounts each. Run `pnpm infra:down` to stop services and retain the named volumes. See the [storage guide](docs/DATABASE.md) for the migration workflow.

Seeding accepts `localhost`, `127.0.0.1` and `[::1]` by default. For an intentional remote development seed, verify the target in `DATABASE_URL` and run `NODE_ENV=development pnpm db:seed --allow-remote`. Seeding rejects host overrides in URL query parameters and always refuses `NODE_ENV=production`. Check local tunnels separately because a loopback address can forward to another machine.

## AI usage log

### Development assistance

OpenAI Codex helped implement and debug the app, write tests, deploy the release and prepare these guides. This log summarizes the requests and the checks used to review the results.

| Request | How Codex helped | Verification |
| --- | --- | --- |
| Investigate the board flickering during typing | Traced header controls disappearing on save and kept them mounted during short saves. | [Chrome regression](tests/workspace-browser.ts) checks focus, mounted buttons and saved text after reload. |
| Let small API objects sync without changing drawing defaults | Separated the input size constraint from the drawing minimum and added a compact text layout. | [Evaluation test](tests/evaluation.integration.ts) checks creation, live resize, invalid dimensions and role restrictions. |
| Deploy and exercise the release | Prepared the Railway configuration, ran browser checks with synthetic accounts and reviewed the submission checklist. | [Hosted evidence](PROGRESS.md#railway-verification) records results and remaining checks. |

### AI inside the product

The [worker](apps/worker/src/groq.ts) sends selected note text, a diagram prompt or board text to Groq according to the requested action. The default model is `openai/gpt-oss-20b`. An owner or editor starts each job from **AI facilitator**. Use synthetic examples when testing on a shared screen.

| Tool | Example input | What to verify |
| --- | --- | --- |
| **Group stickies** (`cluster`) | Select notes about slow builds and missing documentation. | Each selected note appears once in a labelled group. Unselected notes stay put. |
| **Draw diagram** (`diagram`) | “Draw the architecture of a URL shortener” | Move a generated component. Its connectors follow it and the labels remain editable. |
| **Summarize board** (`summary`) | “Decision: use PostgreSQL. Next step: Add integration tests.” | Check the decision and action items against the original notes. |

One live-model diagram failed validation in local testing. The [worker](apps/worker/src/jobs.ts) now retries an invalid diagram once. The [AI regression test](tests/ai.integration.ts) simulates a connector with a missing endpoint and verifies that two invalid results leave the board untouched. Another editor can undo a completed result unless a later edit conflicts. See [AI inputs, validation and retries](docs/AI.md).

## Railway package

Run `pnpm test:railway` with Docker Compose and Chrome for the [local image check](docs/DEPLOYMENT.md#railway-package). The app container serves the frontend, API, sync and worker. A private PostgreSQL service holds board data and the job queue. See the [deployment guide](docs/DEPLOYMENT.md#railway-package) for the production configuration.

## Documentation

| Topic | Guides |
| --- | --- |
| Scope and schedule | [Competition brief](docs/REQUIREMENTS.md) · [Roadmap](ROADMAP.md) · [Tasks](TASKS.md) · [Progress](PROGRESS.md) |
| System design | [Architecture](ARCHITECTURE.md) · [Technology choices](docs/TECH_STACK.md) · [Database](docs/DATABASE.md) |
| Collaboration | [API contracts](docs/API.md) · [CRDT and undo](docs/CRDT.md) · [AI jobs](docs/AI.md) |
| Product and quality | [Interaction design](docs/UI_UX.md) · [Testing](docs/TESTING.md) · [Deployment](docs/DEPLOYMENT.md) |
| Development and review | [Working conventions](AGENTS.md) · [Walkthrough preparation](docs/WALKTHROUGH.md) |

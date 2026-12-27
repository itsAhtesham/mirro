# Mirro

Mirro is a realtime collaborative whiteboard for the India AI Open Round 2 Full Stack Developer challenge at the Scale level. Teams can sketch systems, group ideas and turn a discussion into action items on a shared canvas.

**Status · Mandatory features verified locally.** The clean checkout passed 103 unit tests and 12 integration suites. The [local QA record](PROGRESS.md#phase-14-local-verification) also covers backup restoration and the three real Groq actions. The slowest local 2,000-object opening in this round took 471 ms. Repeat it with `pnpm test:performance`. Hosted verification is pending.

## Railway package

Run `pnpm test:railway` with Docker Compose and Chrome for the [local image check](docs/DEPLOYMENT.md#railway-package). The app container serves the frontend, API, sync and worker. A private PostgreSQL service holds board data and the job queue. See the [deployment guide](docs/DEPLOYMENT.md#railway-package) before hosting.

## Run locally

Use Node.js 22.18.0 and pnpm 10.33.4 to match CI. From the repository root run

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [the preview](http://localhost:5173). In a second terminal run `pnpm smoke` to verify the web entry page and all three health responses. Stop the watchers with Ctrl+C. No credentials or database are needed for this preview.

| Workspace | Local endpoint | Current responsibility |
| --- | --- | --- |
| apps/web | http://localhost:5173 | Preview, account screens or shared demo |
| apps/api | http://127.0.0.1:4100/health | Sessions, workspaces, invitations and board REST forwarding |
| apps/sync | http://127.0.0.1:4101/health | Session checks and Yjs board writers |
| apps/worker | http://127.0.0.1:4102/health | Worker process health |

To change server ports, copy `.env.example` to `.env` and edit the relevant port values. Restart development processes after changing them. The config package validates each service's own port. Shared response types live in `packages/shared`, React components in `packages/ui` and typed storage operations in `packages/database`.

### Try authentication

Stop the preview. Follow the [local storage instructions](#optional-local-storage) to set a single-quoted PostgreSQL password in the ignored root `.env`. Leave `DATABASE_URL` empty for Compose. Install dependencies, then run

```sh
pnpm infra:up
pnpm db:migrate
pnpm dev:auth
```

Open [Mirro](http://localhost:5173) and choose **Create account**. Use a display name, email and a 15–128 character passphrase. Registration opens a private board without seeding. Add a sticky, wait for **Live**, sign out, then sign back in to reopen it. The default WebSocket origin is `http://localhost:5173`. Set `PUBLIC_ORIGIN` to match the address you open.

Sessions last one hour. Refreshing restores a valid session and reopens the selected board. Edits to existing objects can survive a same-tab offline reload. **Sign out** revokes that session. Separate logins stay active. Run `pnpm test:auth` with Docker Compose and Chrome for an isolated [authentication test](docs/TESTING.md#authentication).

### Share a board with another account

1. In account mode, select **New workspace** and create a board. The workspace creator can add boards. Guests see only boards they have joined.
2. Open **Share**, choose editor, commenter or viewer and click **Create link**. Copy the invitation before closing the dialog. Each link works once and expires in seven days. Revoke unused invitations from the same dialog.
3. Open the link in a separate browser profile. Sign in or register, then accept. Both profiles should see the same sticky edits.
4. As owner, refresh the sharing list and change the editor to viewer. The other browser keeps receiving edits and loses editing controls. Commenters can add and reply to threads on existing objects. Viewers can read discussions.

Run `pnpm test:workspaces` for the [four-account check](docs/TESTING.md#workspaces-and-sharing) against disposable local storage.

### Try the shared board

Complete [local storage setup](#optional-local-storage) below, including migrations and seeding. Stop any existing preview and run `pnpm dev:board`. This enables `MIRRO_DEMO=true` for one seeded board. Keep it on your machine. Anyone with access to the demo can select the owner role.

1. Open the [owner](http://localhost:5173/) and [editor](http://localhost:5173/?role=editor) in separate browser windows. Use the [viewer](http://localhost:5173/?role=viewer) to check read-only access.
2. Click **Sticky note** as owner. Drag its top edge or focus the handle and use arrow keys. Type in the same note as editor.
3. Go offline in the editor tab and edit an existing note. Wait for **Saved on this device** and reload the same tab. Change the note in the owner tab and reconnect the editor. **Live** with no pending edits means the server acknowledged the queue. Creating new objects requires a connection.

If creation is unconfirmed, choose **Retry note** in the same tab. Mirro reuses the original request even if the note already appeared. Concurrent edits can take a note beyond the 4,096-unit input limit. Both edits remain visible. Shorten the note to resume typing.

Run `pnpm test:board` with Docker Compose and Google Chrome installed for the [isolated browser test](docs/TESTING.md#board-integration). It creates its own database and needs no local credentials.

### Draw on the board

Choose a drawing tool and click or drag on the canvas. Click the two shapes you want to connect. Drag a frame around objects, then drag its top grip to move the contents. Hold Space to pan. Use Ctrl/Cmd+Z to undo and Ctrl/Cmd+Shift+Z to redo while the board has focus. See the [keyboard shortcuts](docs/UI_UX.md).

### Local evaluation and collaboration

Run `EVAL_ENABLED=true pnpm dev:auth` after local account setup. Leave the flag unset during normal development. Create a test board with `POST /api/eval/session`. Keep the result private. Open `/#eval/<board_id>` and paste one role token into **Board token**. For a second participant use a separate tab with another token. The full [evaluation contract](docs/API.md#local-evaluation-and-presence) and [browser checks](docs/TESTING.md#local-collaboration) explain the roles and timings.

### Checks

Run `pnpm check` for formatting, linting, dependency rules, the production build, strict type checks and Vitest. Individual commands are `pnpm format:check`, `pnpm lint`, `pnpm build`, `pnpm typecheck` and `pnpm test`. Run `pnpm format` to apply Prettier to code and configuration.

For the [mandatory regression run](docs/TESTING.md#mandatory-regression-run), install Docker Compose, Chrome and OpenSSL. After `pnpm check`, run `pnpm exec tsx --test --test-concurrency=1 tests/*.integration.ts`. The suites create disposable storage and use a synthetic AI provider. See the [Groq instructions](docs/TESTING.md#ai-facilitator) to repeat the three AI actions with a real model.

### Offline reload and versions

Apply the latest local migrations with `pnpm db:migrate` before starting account mode. Open the board online first using Chrome on localhost. IndexedDB retains the current canvas and pending changes to existing objects in that tab. Offline reload requires the service worker and a cached application shell. Keep the tab open if local storage is unavailable. On reconnect the app restores the session and checks board access before sending pending work.

Choose **Versions** on an account board to inspect saved objects. Owners and editors can name a version. An owner can restore it after confirmation. Look for **Before restore** to recover the previous canvas. A stale tab can copy a draft or download its object data after reconnect. Run `pnpm test:history` for the [recovery checks](docs/TESTING.md#offline-and-history).

### Comments and mentions

Apply migration 0006 with `pnpm db:migrate` to your local database, then run `pnpm dev:auth`. Open an account board in two independent browser profiles. Invite the second user as a commenter. Choose **Comments → New thread**, click an object and post a comment. Open its numbered pin to reply. A commenter can discuss the object while its drawing controls remain read-only.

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

## What the project will demonstrate

- An infinite canvas with editable objects, connectors, frames and per-user undo.
- Role-based workspaces, shared boards, live cursors, offline editing and restorable history.
- Object discussions with mentions and notifications.
- A Groq facilitator that groups stickies, draws editable diagrams and summarizes the board with action items. Editors can undo each result together.

The proposed implementation uses a React canvas, a Node.js API, a Yjs sync service and an asynchronous AI worker. PostgreSQL stores board state, queues AI work and signals consumers after commit.

## Documentation

| Topic | Guides |
| --- | --- |
| Scope and schedule | [Competition brief](docs/REQUIREMENTS.md) · [Roadmap](ROADMAP.md) · [Tasks](TASKS.md) · [Progress](PROGRESS.md) |
| System design | [Architecture](docs/ARCHITECTURE.md) · [Technology choices](docs/TECH_STACK.md) · [Database](docs/DATABASE.md) |
| Collaboration | [API contracts](docs/API.md) · [CRDT and undo](docs/CRDT.md) · [AI jobs](docs/AI.md) |
| Product and quality | [Interaction design](docs/UI_UX.md) · [Testing](docs/TESTING.md) · [Deployment](docs/DEPLOYMENT.md) |
| Development and review | [Working conventions](AGENTS.md) · [Walkthrough preparation](docs/WALKTHROUGH.md) |

## Acceptance targets

Demonstrate simultaneous editing in six browsers and support 10+ concurrent editors. Load 2,000 objects in under 2 seconds, measure smooth panning and show that offline edits merge. Verify the mandatory features on the deployed link. Results will be recorded in [progress](PROGRESS.md).

# Mirro

Mirro is a planned realtime collaborative whiteboard for the India AI Open Round 2 Full Stack Developer challenge at the Scale level. Teams will be able to sketch systems, group ideas and turn a discussion into action items on a shared canvas.

**Status · Local workspace scaffold.** The React preview and three service health endpoints run locally. Board editing, database access, realtime sync and AI processing are still planned.

## Run locally

Use Node.js 22.18.0 and pnpm 10.33.4 to match CI. From the repository root run

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [the preview](http://localhost:5173). In a second terminal run `pnpm smoke` to verify the web entry page and all three health responses. Stop the watchers with Ctrl+C. No credentials or database are needed for this preview.

| Workspace | Local endpoint | Current responsibility |
| --- | --- | --- |
| apps/web | http://localhost:5173 | Vite and React preview |
| apps/api | http://127.0.0.1:4100/health | API process health |
| apps/sync | http://127.0.0.1:4101/health | Sync process health |
| apps/worker | http://127.0.0.1:4102/health | Worker process health |

To change server ports, copy `.env.example` to `.env` and edit the relevant port values. Restart development processes after changing them. The config package validates each service's own port. Shared response types live in `packages/shared` and React components in `packages/ui`. The database and CRDT packages reserve their public entry points for Phases 2 and 3.

### Checks

Run `pnpm check` for formatting, linting, dependency rules, the production build, strict type checks and Vitest. Individual commands are `pnpm format:check`, `pnpm lint`, `pnpm build`, `pnpm typecheck` and `pnpm test`. Run `pnpm format` to apply Prettier to code and configuration.

### Optional local storage

With Docker Compose installed, set a unique local `POSTGRES_PASSWORD` in the ignored root `.env` file. Run `pnpm infra:up` to start PostgreSQL on 127.0.0.1 port 55432 and Redis on port 56379. The database and username are both `mirro`. Run `pnpm infra:down` to stop the services and retain their named volumes. The other connection and provider settings in the example are reserved for later phases.

## What the project will demonstrate

- An infinite canvas with editable objects, connectors, frames and per-user undo.
- Role-based workspaces, shared boards, live cursors, offline editing and restorable history.
- Object discussions with mentions and notifications.
- An AI facilitator that clusters sticky notes, converts prompts to editable diagrams and summarises the board with action items. Each result should sync and support undo.

The proposed implementation uses a React canvas, a Node.js API, a Yjs sync service and an asynchronous AI worker. PostgreSQL stores durable state and Redis carries background jobs. The first prototype will test how two browser clients and a REST caller edit the same board during a disconnect.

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

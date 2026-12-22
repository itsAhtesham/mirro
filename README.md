# Mirro

Mirro is a planned realtime collaborative whiteboard for the India AI Open Round 2 Full Stack Developer challenge at the Scale level. Teams will be able to sketch systems, group ideas and turn a discussion into action items on a shared canvas.

**Status · Design and planning.** This repository contains the project specification and implementation plan. There is no runnable application or live demo yet.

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

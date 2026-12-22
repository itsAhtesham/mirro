# Technology choices

## Confirmed project standard

All workspaces and tests inherit strict TypeScript from `tsconfig.base.json`. The [root manifest](../package.json) pins pnpm and the development tools. Each app declares its runtime dependencies and `pnpm-lock.yaml` records the resolved versions. ESLint, Prettier, dependency-cruiser and Vitest run through `pnpm check`. Follow the [module boundaries](../AGENTS.md#typescript-and-module-boundaries).

## Proposed tools

The scaffold uses pnpm workspaces, React, Vite, Fastify and Zod. The database package uses Drizzle with node-postgres. BullMQ is exercised by the storage integration test. Remaining choices below are proposed defaults. Hosting and model providers remain open.

| Layer | Proposed choice | Reason and first check |
| --- | --- | --- |
| Repository | pnpm workspaces, optional Turborepo | Share schemas and board commands between processes. Verify a clean install and build. |
| Web | React, Vite, Tailwind CSS, shadcn/ui | Compose the workspace shell, dialogs and controls. Verify keyboard focus and accessible menus. |
| Canvas | React Konva with a DOM text editor | Draw interactive shapes and connectors while retaining native text input. Benchmark viewport culling, text editing and zoom at 2,000 objects. |
| Local UI | Zustand | Keep tool choice, viewport and selection separate from shared board data. Test independent selections. |
| Collaboration | Yjs, Hocuspocus candidate, IndexedDB via y-indexeddb | Model fields separately and cache offline state. Prototype write interception, permission checks, persistence before broadcast and reconnect. If the server adapter cannot enforce ordering, use a smaller WebSocket adapter with Yjs sync messages. |
| API | Node.js, Fastify, Zod | Reuse validated request schemas. Assert exact evaluation payloads in contract tests. |
| Identity | Short-lived bearer tokens, server-side membership checks and a maintained password hashing library | Support evaluator tokens and revocation. Test role changes on open connections. |
| Storage | PostgreSQL and Drizzle ORM | Couple update appends, sequence checks and undo records transactionally. Test migrations and snapshot replay. |
| Jobs | Redis and BullMQ | Separate long model calls from interactive edits. Test retries and duplicate delivery. |
| AI | Provider adapter for Gemini or OpenAI | Choose after checking available credentials, output quality, latency and cost. Validate structured responses with deterministic fixtures and a live smoke test. |
| Testing | Vitest and Playwright | Test domain rules, independent browser sessions and offline behaviour. Include real service integration tests. |
| Operations | Docker Compose, reverse proxy with TLS, GitHub Actions | Reproduce the service topology locally and verify public HTTPS and WebSocket access on deployment. |

## Decisions to defer

Prove the sync and undo model before committing to the WebSocket adapter. Select hosting after checking support for persistent connections, durable storage and a background worker. Choose export and voice libraries after testing representative boards and target browsers. See [architecture](ARCHITECTURE.md) for service boundaries.

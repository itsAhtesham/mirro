# Technology choices

## Confirmed project standard

All workspaces and tests inherit strict TypeScript from `tsconfig.base.json`. The [root manifest](../package.json) pins pnpm and the development tools. Each app declares its runtime dependencies and `pnpm-lock.yaml` records the resolved versions. ESLint, Prettier, dependency-cruiser and Vitest run through `pnpm check`. Follow the [module boundaries](../AGENTS.md#typescript-and-module-boundaries).

## Proposed tools

The scaffold uses pnpm workspaces, React, Vite, Fastify and Zod. The database package uses Drizzle with node-postgres. PostgreSQL delivers async work through leases and notifications. The collaboration prototype uses Yjs, ws and Playwright. Remaining choices below are proposed defaults. Phase 11 uses Groq for local verification. Railway is the proposed two-service host. The [container check](DEPLOYMENT.md#railway-package) runs locally.

| Layer | Proposed choice | Reason and first check |
| --- | --- | --- |
| Repository | pnpm workspaces, optional Turborepo | Share schemas and board commands between processes. Verify a clean install and build. |
| Web | React, Vite, Tailwind CSS, shadcn/ui | Compose the workspace shell, dialogs and controls. Verify keyboard focus and accessible menus. |
| Canvas | Transformed HTML scene and SVG connectors | Keep native text selection and Yjs anchors across the six drawing types. SVG projects attached lines from object bounds. Cull offscreen elements after projecting attached lines. See the [2,000-object measurements](TESTING.md#measurement-protocol). |
| Local UI | React state for the board viewport, tool and selection | These values belong to one tab. Verify that a second browser opens with its own view. |
| Collaboration | Yjs, ws, IndexedDB and a service worker | The [browser cache](../apps/web/src/board/offline.ts) commits the snapshot, generation and pending operations together. The writer rechecks permission before replay. |
| API | Node.js, Fastify, Zod | Reuse validated request schemas. Assert exact evaluation payloads in contract tests. |
| Identity | Argon2id via @node-rs/argon2, opaque PostgreSQL sessions, Fastify rate limiting | Verify expiry and logout on HTTP and existing sockets. Evaluation sessions follow in Phase 8. |
| Storage | PostgreSQL and Drizzle ORM | Couple update appends, sequence checks and undo records transactionally. Test migrations and snapshot replay. |
| Jobs | PostgreSQL with LISTEN/NOTIFY | The [worker](../apps/worker/src/jobs.ts) claims eligible jobs, retries at the next deadline and wakes sync after validation. Durable rows survive restarts. |
| AI | [Groq adapter](../apps/worker/src/groq.ts) with `openai/gpt-oss-20b` | Generate typed content via strict JSON, verify locally and construct editable Yjs changes on the server. |
| Testing | Vitest and Playwright | Test domain rules, independent browser sessions and offline behaviour. Include real service integration tests. |
| Operations | Docker Compose, reverse proxy with TLS, GitHub Actions | Reproduce the service topology locally and verify public HTTPS and WebSocket access on deployment. |

## Authentication choices

Phase 4 uses 19 MiB of memory, two iterations and one lane for Argon2id, following the [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). The 15-character minimum follows the [authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html). The [session](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [WebSocket](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html) guides informed token generation, digest storage, origin checks and message authorization.

## Decisions to defer

Test undo and benchmark the adapter with larger boards before deployment. Select hosting after checking support for persistent connections, durable storage and a background worker. Choose export and voice libraries after testing representative boards and target browsers. See [architecture](ARCHITECTURE.md) for service boundaries.

# Technology choices

## Confirmed project standard

All workspaces and tests inherit strict TypeScript from `tsconfig.base.json`. The [root manifest](../package.json) pins pnpm and the development tools. Each app declares its runtime dependencies and `pnpm-lock.yaml` records the resolved versions. ESLint, Prettier, dependency-cruiser and Vitest run through `pnpm check`. Follow the [module boundaries](../AGENTS.md#typescript-and-module-boundaries).

## Release stack

The [deployed architecture](../ARCHITECTURE.md) shows the running services, data model and trade-offs. The web app uses React, Vite and CSS. The canvas positions HTML objects and draws SVG connectors. Yjs handles shared state. IndexedDB stores offline edits. Fastify handles HTTP requests and `ws` carries live updates.
PostgreSQL stores Drizzle-managed data, snapshots and jobs. The [worker](../apps/worker/src/jobs.ts) calls the [Groq adapter](../apps/worker/src/groq.ts). [Railway](DEPLOYMENT.md) runs one app replica and a private database. Vitest and Playwright cover domain and browser behaviour.
## Authentication choices

Phase 4 uses 19 MiB of memory, two iterations and one lane for Argon2id, following the [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). The 15-character minimum follows the [authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html). The [session](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [WebSocket](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html) guides informed token generation, digest storage, origin checks and message authorization.

## Scaling limit

A single replica owns live board writers. A second instance would need a way to coordinate board ownership, route edits and forward cursor events. See the [trade-offs](../ARCHITECTURE.md#trade-offs).

# Submission deployment plan

Verification is local only. Publication is paused at the owner’s request. No host or live URL is configured. This checklist describes a proposed Docker deployment. The brief requires a working live link, enabled evaluation hooks and a public GitHub repository created after the brief unlocks.

## Local Phase 9 migration and browser recovery

Apply `pnpm db:migrate` to the chosen local database before starting the updated sync service. Migration 0005 copies the operation receipts of existing boards before the first compaction. Run `pnpm test:history` against its isolated disposable database. Serve the application at the origin root, including `/offline.js` with a JavaScript content type. Chrome permits service workers on localhost and secure origins. The shell uses Cache Storage and the board uses IndexedDB. Clearing site data removes unsent edits. Keep one sync process per board.

## Phase 11 local worker

Apply migration 0007 before starting accounts. Use the configured local Redis port or supply a private `REDIS_URL`. Start the API, sync, worker and web processes together with `pnpm dev:auth`. Use `AI_PROVIDER=groq`, `AI_MODEL=openai/gpt-oss-20b` and a server-only `AI_API_KEY`. Keep the Groq key outside the web bundle and logs. A missing credential produces a failed job. A disconnected queue leaves jobs in PostgreSQL for dispatch. Check a completed [test job](TESTING.md#ai-facilitator) as well as process health when diagnosing an installation.

## Topology

Serve the built web app over HTTPS. Route `/api/` to the API and `/sync/` to a persistent WebSocket service through the same TLS proxy. Run the AI worker separately. Keep PostgreSQL and Redis private with persistent storage. Verify the hosting plan supports long-lived sockets and workers during judging.

## Environment contract

| Variable | Owner and purpose |
| --- | --- |
| PUBLIC_ORIGIN | Web origin used by the API, proxy and sync origin checks |
| DATABASE_URL | Private PostgreSQL connection for trusted services |
| REDIS_URL | Queue connection and optional Pub/Sub delivery |
| NODE_ENV | Set to `production` for account mode. Demo identities are forbidden in production. |
| AI_PROVIDER, AI_MODEL, AI_API_KEY | Worker configuration and provider credential |
| TRUSTED_PROXIES | Comma-separated IP addresses of trusted direct reverse proxies. Blank disables forwarded IP trust. |
| EVAL_ENABLED | Enable required test hooks on the submission deployment |

Keep real values in the host's secret store. Exclude screenshots, credentials and bearer tokens from Git, build output and logs. Do not expose private configuration in the frontend bundle. Opaque sessions require no signing secret. Before deployment, verify the exact public origin, proxy client addresses and registration and login throttling behind the TLS proxy. The local limits count requests by IP in one API process. Preserve the browser Origin and Set-Cookie headers through the proxy. Verify session restoration over HTTPS after refresh, and confirm that revoked cookies fail. Exclude Cookie headers and invitation bodies from request logs.

## Local verification and proxy boundary

Use one writer process with a loopback API and sync listener. Only the reverse proxy should accept external traffic. A proxy must replace forwarding headers using its connection address. Trust only that proxy's exact address in `TRUSTED_PROXIES`. Never enable loopback trust behind an unsanitized development proxy. The account limiter is per API process. Session creation uses a separate bucket. The database retains the isolated test boards after their credentials expire. Provision evaluation sessions in a disposable environment with a storage budget.

The [loopback test](../tests/tls.integration.ts) creates a short-lived certificate and terminates HTTPS locally. Chrome ignores that private certificate only in the isolated test context. [Proxy tests](../tests/evaluation.integration.ts) cover direct IP counting and configured upstream IPs. Check public DNS, CA trust, client IP sanitization, WSS idle timeouts, exact origin, flag alignment between API and sync, secure cookie restoration and rate-limit reset again at the eventual host. Build the web app with the same evaluation flag. Never publish the test relay or Vite.

## Release sequence

1. Verify the repository creation time against the unlock time and check public access in a signed-out browser. Review files and history for private data before publication.
2. Select a tested commit. Build pinned images, run automated checks, back up durable data and verify that the backup can be restored in isolation.
3. Apply compatible migrations once. Start storage, sync, API, worker and web proxy. Check database access, queue consumption, WebSocket upgrade, TLS and reconnect behaviour.
4. Set `EVAL_ENABLED=true` for evaluation. Use isolated evaluation boards. Ensure session creation works without an interactive login and all object calls enforce bearer roles. Keep automated concurrent traffic viable.
5. Run the [verification plan](TESTING.md) from outside the host. Confirm six-browser editing, 10+ editor support, offline merge, restore, 2,000-object performance, comments and all three real AI features.
6. Record the exact URL, commit, live results and any limitations. Check the portal deadline and submission fields. Submit the project and retain confirmation. Keep services available for judging.

## Recovery and optional scale

Monitor socket disconnects, failed durable writes, snapshot age, queue delay and model failures. If a release fails, stop incompatible writers, preserve pending data and return to the last schema-compatible images. Verify replay and evaluation endpoints before reopening traffic. Avoid overwriting newer user data with an old backup.

For the two-instance bonus, route test clients to distinct sync instances. Confirm cross-instance changes and presence through Redis Pub/Sub, simulate a disconnect and check log catch-up. Record which instance handled each test client.

# Submission deployment plan

The [Railway image](#railway-package) was tested locally. Publication remains paused pending owner approval. The competition requires a live link, enabled evaluation hooks and an eligible public repository. The local package still needs verification on the actual host.

## Local Phase 9 migration and browser recovery

Apply `pnpm db:migrate` to the chosen local database before starting the updated sync service. Migration 0005 copies the operation receipts of existing boards before the first compaction. Run `pnpm test:history` against its isolated disposable database. Serve the application at the origin root, including `/offline.js` with a JavaScript content type. Chrome permits service workers on localhost and secure origins. The shell uses Cache Storage and the board uses IndexedDB. Clearing site data removes unsent edits. Keep one sync process per board.

## Phase 11 local worker

Apply migration 0007 before starting accounts. Upgrade the sync process and worker together. Start the API, sync, worker and web processes together with `pnpm dev:auth`. Use `AI_PROVIDER=groq`, `AI_MODEL=openai/gpt-oss-20b` and a server-only `AI_API_KEY`. Keep the Groq key outside the web bundle and logs. A missing credential produces a failed job. The worker reads due PostgreSQL rows after startup and after listener reconnection. Check a completed [test job](TESTING.md#ai-facilitator) as well as process health when diagnosing an installation.

## Railway package

The release uses two Railway services in one project. PostgreSQL stores all boards, updates and queued jobs. A single app service runs the [supervisor](../scripts/railway.ts), API, sync, worker and [Caddy](../infra/Caddyfile). Railway terminates TLS. Caddy serves the built canvas and forwards `/api/*` and `/sync/*` on one origin. The internal services bind to loopback. Use a single replica so each board has one live writer. Avoid concurrent writers during rollout and drain old sessions before switching.

### Test the image locally

Run `pnpm test:railway` from the repository root with Docker Compose, pnpm and Chrome. The [smoke test](../tests/railway.smoke.ts) builds the root [Dockerfile](../Dockerfile) with evaluation enabled and runs the image on a temporary loopback port with a 512 MiB memory limit and one CPU. It creates synthetic evaluator sessions, opens the packaged client and checks a REST creation in a live browser, followed by a browser edit seen in a viewer GET. It creates an ordinary account and submits a summary. The isolated worker must report the missing credential through the job panel. The real Groq workflow is a separate [opt-in test](TESTING.md#ai-facilitator). The smoke check uses no Railway account, domain or model key.

### Railway settings after owner approval

Start with the application using `EVAL_ENABLED=false` for a private rehearsal. Enable the competition hooks only on the approved candidate. The public session route lets anyone create isolated boards on the deployment. Keep an eye on storage and provider usage. Set the same flag for build and runtime and rebuild when it changes.

1. Check the [trial credit and network limits](https://docs.railway.com/pricing/free-plan) in the dashboard. Use one project, check the displayed credit expiry and leave billing upgrades off. Create one private [PostgreSQL service](https://docs.railway.com/databases/postgresql) with a volume. Name it `Postgres`. Use a direct connection because LISTEN needs session affinity. Keep the database off the public network.
2. Create an empty application service with one replica. Use the repository root, [Dockerfile autodetection](https://docs.railway.com/builds/dockerfiles), a generated Railway domain and the HTTP [health check](https://docs.railway.com/deployments/healthchecks) at `/health`. Use the injected `PORT`. Reserve a domain before starting the release so the app knows which browser origin to accept. The launcher defaults to `https://` plus `RAILWAY_PUBLIC_DOMAIN`. For a different hostname supply the exact HTTPS `PUBLIC_ORIGIN` without a path.
3. In the **app service** variables, reference the database as `DATABASE_URL=${{Postgres.DATABASE_URL}}`. Set `AI_PROVIDER=groq` and enter `AI_API_KEY` privately as a runtime secret. Leave `AI_MODEL` unset for the tested default or choose a tested supported model. For the submission candidate set `EVAL_ENABLED=true` before the Docker build and at runtime. The root Dockerfile only accepts that flag as a build argument. An inconsistent flag fails startup. Keep evaluation off on other installations.
4. Review the exact tracked revision, ignore files and history. Select the approved revision for deployment. The image applies compatible database migrations before starting services. It never calls the seed command. Only the worker child receives the Groq credential. The public port opens after migrations and all three local health probes. A required process exiting stops its siblings. Set a restart policy and monitor application logs and resource usage.
5. Confirm the public origin from another network. Check secure sign-in, reload, WSS edits, undo, `/offline.js`, evaluator roles and a real model job. Verify Railway's [client IP header](https://docs.railway.com/networking/public-networking/specs-and-limits) at the edge and test IP throttling. Validate Groq egress, especially on a restricted trial. Keep evaluation boards isolated and retain evidence without session tokens.

Back up the existing PostgreSQL volume before switching. Stop any old dispatcher and sync process before running the replacement. Existing AI rows need no conversion. The startup scan picks up queued requests, pending results and expired leases.

The [idle queue](AI.md#job-lifecycle) avoids periodic dispatch queries. Its two listeners maintain PostgreSQL sessions. Connected editors, database traffic, Groq calls and retries can keep services active. Check usage and the credit expiry before judging. A sleeping service resumes only when the host wakes it. The next startup scan recovers due rows and interrupted work. Assess cold opens through the public URL separately. A free trial does not guarantee uninterrupted uptime or the two-second target.

## Topology

Serve the built web app over HTTPS. Route `/api/` to the API and `/sync/` to a persistent WebSocket service through the same TLS proxy. Run the AI worker separately. Keep PostgreSQL private with persistent storage. Verify the hosting plan supports long-lived sockets and workers during judging.

## Environment contract

| Variable | Owner and purpose |
| --- | --- |
| PUBLIC_ORIGIN | Exact browser origin used for API and socket checks. The image derives it from RAILWAY_PUBLIC_DOMAIN by default. |
| DATABASE_URL | Private PostgreSQL connection for the services and long-lived AI listeners |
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

## Local restore drill

Run `pnpm test:history` before selecting a release. The [restore check](TESTING.md#offline-and-history) uses PostgreSQL 16 to create a logical archive, restore it into a second database and exercise replay, operation receipts and a new edit. The drill restores synthetic data into a separate database within the temporary PostgreSQL container. It covers database replay and write readiness. Hosted storage replacement, DNS failover and worker queue recovery need a separate release rehearsal. For hosted recovery, restore a provider backup into isolated storage, restrict worker delivery until the board and access checks pass, and compare the restored board revision with the recorded backup time. Record the recovery duration and any missing edits before reopening access.

## Recovery and optional scale

Monitor socket disconnects, failed durable writes, snapshot age, queue delay and model failures. If a release fails, stop incompatible writers, preserve pending data and return to the last schema-compatible images. Verify replay and evaluation endpoints before reopening traffic. Avoid overwriting newer user data with an old backup.

For the two-instance bonus, route test clients to distinct sync instances. Confirm cross-instance changes and presence through Redis Pub/Sub, simulate a disconnect and check log catch-up. Record which instance handled each test client.

# Submission deployment plan

No host, live URL or deployment scripts are configured. This checklist describes a proposed Docker deployment. The brief requires a working live link, enabled evaluation hooks and a public GitHub repository created after the brief unlocks.

## Topology

Serve the built web app over HTTPS. Route `/api/` to the API and `/sync/` to a persistent WebSocket service through the same TLS proxy. Run the AI worker separately. Keep PostgreSQL and Redis private with persistent storage. Verify the hosting plan supports long-lived sockets and workers during judging.

## Proposed environment contract

| Variable | Owner and purpose |
| --- | --- |
| PUBLIC_ORIGIN | Web origin used by the API, proxy and sync origin checks |
| DATABASE_URL | Private PostgreSQL connection for trusted services |
| REDIS_URL | Queue connection and optional Pub/Sub delivery |
| NODE_ENV | Set to `production` for account mode. Demo identities are forbidden in production. |
| AI_PROVIDER, AI_MODEL, AI_API_KEY | Worker configuration and provider credential |
| EVAL_ENABLED | Enable required test hooks on the submission deployment |

Keep real values in the host's secret store. Exclude screenshots, credentials and bearer tokens from Git, build output and logs. Do not expose private configuration in the frontend bundle. Opaque sessions require no signing secret. Before deployment, verify the exact public origin, proxy client addresses and registration and login throttling behind the TLS proxy. The local limits count requests by IP in one API process. Preserve the browser Origin and Set-Cookie headers through the proxy. Verify session restoration over HTTPS after refresh, and confirm that revoked cookies fail. Exclude Cookie headers and invitation bodies from request logs.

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

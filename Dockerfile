FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig*.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/sync/package.json ./apps/sync/
COPY apps/web/package.json ./apps/web/
COPY apps/worker/package.json ./apps/worker/
COPY packages/config/package.json ./packages/config/
COPY packages/crdt/package.json ./packages/crdt/
COPY packages/database/package.json ./packages/database/
COPY packages/shared/package.json ./packages/shared/
COPY packages/ui/package.json ./packages/ui/
RUN corepack enable && pnpm install --frozen-lockfile
COPY apps ./apps
COPY packages ./packages
# This is the only build variable. Never pass provider keys or DB URLs to Vite.
ARG EVAL_ENABLED=false
RUN pnpm -r --workspace-concurrency=1 run build && \
    printf '%s' "$EVAL_ENABLED" > evaluation.flag
RUN CI=true pnpm install --prod --offline --frozen-lockfile --ignore-scripts

FROM caddy:2-alpine AS proxy
FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=proxy /usr/bin/caddy /usr/local/bin/caddy
COPY --from=build /app/evaluation.flag ./evaluation.flag
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps ./apps
COPY package.json ./
COPY infra/Caddyfile ./infra/Caddyfile
COPY scripts/railway.ts ./scripts/railway.ts
USER node
EXPOSE 8080
CMD ["node", "scripts/railway.ts"]

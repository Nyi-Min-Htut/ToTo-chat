FROM golang:1.26.11 AS web-proxy
WORKDIR /src
COPY apps/web/proxy/main.go .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /gather-web main.go

FROM oven/bun:1.4.4 AS build
WORKDIR /app

COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
RUN bun install --frozen-lockfile

COPY tsconfig.json flow.md ./
COPY apps/ apps/
COPY packages/ packages/
COPY scripts/build-guide.ts scripts/
RUN bun run build

FROM oven/bun:1.4.4
WORKDIR /app
# Railway start overrides can use Bun workspace filters in the runtime image.
COPY package.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/web/dist ./apps/web/dist
# Keep the workspace start command and its local Bun fallback available.
COPY apps/web/start.sh apps/web/serve.mjs apps/web/static.ts ./apps/web/
COPY apps/api/src/log.ts ./apps/api/src/log.ts
COPY --from=web-proxy /gather-web /usr/local/bin/gather-web
COPY scripts/start-production.sh ./scripts/start-production.sh

ENV NODE_ENV=production
CMD ["sh", "scripts/start-production.sh"]

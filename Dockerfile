FROM rust:1.100.0-bookworm AS web-proxy
WORKDIR /src
COPY apps/web/proxy/Cargo.toml apps/web/proxy/Cargo.lock ./
COPY apps/web/proxy/src ./src
RUN cargo build --release --locked

FROM oven/bun:1.4.4 AS app-build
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
COPY --from=app-build /app/apps/api/dist ./apps/api/dist
COPY --from=app-build /app/apps/web/dist ./apps/web/dist
COPY --from=app-build /app/apps/api/src/log.ts ./apps/api/src/log.ts
COPY --from=app-build /app/apps/web/serve.mjs /app/apps/web/static.ts ./apps/web/
COPY --from=web-proxy /src/target/release/gather-web /usr/local/bin/gather-web

ENV NODE_ENV=production
CMD ["bun", "--smol", "apps/api/dist/index.js"]

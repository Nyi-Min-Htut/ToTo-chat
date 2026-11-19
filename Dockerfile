FROM oven/bun:1.4.4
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

ENV NODE_ENV=production
CMD ["bun", "--smol", "apps/api/src/index.ts"]

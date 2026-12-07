# syntax=docker/dockerfile:1

# adapter-bun requires Bun 1.4 or newer, both to build and to serve.
FROM --platform=$BUILDPLATFORM oven/bun:1-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN bun run build

# Bun retains optional tooling peers (including native rolldown/lightningcss binaries).
# Install this tree for the target architecture, independently of the JS build.
FROM oven/bun:1-alpine AS production-deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts

FROM oven/bun:1-alpine AS runtime
ENV NODE_ENV=production \
	PORT=3000 \
	HOST=0.0.0.0
WORKDIR /app
COPY --from=production-deps --chown=bun:bun /app/node_modules ./node_modules
COPY --from=build --chown=bun:bun /app/build ./build
COPY --chown=bun:bun package.json server.js ./
COPY --chown=bun:bun drizzle ./drizzle
USER bun
EXPOSE 3000
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s --start-interval=5s --retries=3 \
	CMD ["sh", "-c", "wget -q --spider http://127.0.0.1:${PORT:-3000}/api/health"]
# --smol grows the heap more slowly and collects garbage more often: the app is small and runs on a Pi.
CMD ["bun", "--smol", "server.js"]

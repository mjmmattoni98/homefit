# syntax=docker/dockerfile:1

# Keep this tag equal to .bun-version: the compiled executable embeds this Bun.
FROM --platform=$BUILDPLATFORM oven/bun:1.5.0-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM base AS build
# Bun cross-compiles the executable for the target architecture, so this stage runs natively.
# Only the small runtime stage needs QEMU for another architecture. Alpine uses musl, including
# for the compiled Bun runtime.
ARG TARGETPLATFORM
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN case "$TARGETPLATFORM" in \
		linux/amd64) compile_target=bun-linux-x64-musl ;; \
		linux/arm64) compile_target=bun-linux-arm64-musl ;; \
		*) echo "Unsupported target platform: $TARGETPLATFORM" >&2; exit 1 ;; \
	esac && \
	HOMEFIT_COMPILE_TARGET="$compile_target" bun run build

FROM alpine:3 AS runtime
# The musl executable links against Alpine's libstdc++/libgcc; HTTPS needs CA roots.
RUN apk add --no-cache ca-certificates libgcc libstdc++ \
	&& addgroup -g 1000 bun \
	&& adduser -u 1000 -G bun -s /bin/sh -D bun
WORKDIR /app
ENV NODE_ENV=production \
	PORT=3000 \
	HOST=0.0.0.0
COPY --from=build --chown=bun:bun /app/build/server ./server
COPY --chown=bun:bun drizzle ./drizzle
USER bun
EXPOSE 3000
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s --start-interval=5s --retries=3 \
	CMD ["sh", "-c", "wget -q --spider http://127.0.0.1:${PORT:-3000}/api/health"]
# --smol is baked into the executable by the compile options in vite.config.ts.
CMD ["./server"]

# syntax=docker/dockerfile:1.7

# Multi-stage build for the wapi monorepo. Produces a single image runnable
# as either the API server (default) or the media worker (override CMD or
# pass WORKER_ROLE=media).

# ───── 1. base — runtime libs (Chromium, ffmpeg, fonts) ────────────────
FROM node:22-bookworm-slim AS base   # ✅ ИЗМЕНЕНО: 20 → 22
ENV PNPM_HOME=/root/.local/share/pnpm
ENV PATH="$PNPM_HOME:$PATH"
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates curl gnupg fonts-liberation \
        libasound2 libatk-bridge2.0-0 libatk1.0-0 libcairo2 libcups2 \
        libdbus-1-3 libdrm2 libexpat1 libgbm1 libglib2.0-0 libgtk-3-0 \
        libnspr4 libnss3 libpango-1.0-0 libx11-6 libx11-xcb1 libxcb1 \
        libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 \
        libxrandr2 libxshmfence1 chromium ffmpeg tini \
 && rm -rf /var/lib/apt/lists/* \
 && corepack enable && corepack prepare pnpm@latest --activate
ENV CHROMIUM_PATH=/usr/bin/chromium
ENV FFMPEG_PATH=/usr/bin/ffmpeg

# ───── 2. deps — install workspace deps ────────────────────────────────
FROM base AS deps
WORKDIR /repo
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY packages/server/package.json packages/server/
COPY packages/sdk/package.json packages/sdk/
COPY packages/openapi-spec/package.json packages/openapi-spec/
RUN pnpm install --no-frozen-lockfile

# ───── 3. build — generate prisma client, compile TS ───────────────────
FROM deps AS build
WORKDIR /repo
COPY packages/server packages/server
COPY packages/sdk packages/sdk
COPY packages/openapi-spec packages/openapi-spec
RUN pnpm --filter @wapi/server exec prisma generate \
 && pnpm --filter @wapi/server build

# ───── 4. runtime — slim image with prod node_modules + dist ───────────
FROM base AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV WORKER_ROLE=all
ENV MEDIA_DIR=/var/lib/wapi/media
ENV CHROMIUM_PROFILES_DIR=/var/lib/wapi/chromium-profiles
ENV HTTP_HOST=0.0.0.0
ENV HTTP_PORT=3000

# Copy workspace + node_modules + built dist
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages/server/node_modules ./packages/server/node_modules
COPY --from=build /repo/packages/server/dist ./packages/server/dist
COPY --from=build /repo/packages/server/prisma ./packages/server/prisma
COPY --from=build /repo/packages/server/package.json ./packages/server/package.json
COPY --from=build /repo/package.json ./package.json
COPY --from=build /repo/pnpm-workspace.yaml ./pnpm-workspace.yaml

# Entry script handles migrate-on-start + role switch.
COPY scripts/docker-entrypoint.sh /usr/local/bin/wapi-entrypoint
RUN chmod +x /usr/local/bin/wapi-entrypoint \
 && mkdir -p /var/lib/wapi/media /var/lib/wapi/chromium-profiles

EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/wapi-entrypoint"]
CMD ["api"]

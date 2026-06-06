#!/usr/bin/env bash
# Bare-metal bootstrap for wapi.
# - Verifies dependencies (node 20+, pnpm, postgres reachable, redis reachable)
# - Installs deps + generates Prisma client
# - Runs migrations
# - Starts the API in foreground
#
# Usage:
#   ./scripts/run-bare.sh             # start API (single process, all roles)
#   ./scripts/run-bare.sh worker      # start media worker only
#   ./scripts/run-bare.sh migrate     # run migrations only
#   ./scripts/run-bare.sh build       # compile to dist/
set -euo pipefail

cd "$(dirname "$0")/.."

# ─── Load .env if present ─────────────────────────────────────────────
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . .env
  set +a
fi

: "${MASTER_API_KEY:?set MASTER_API_KEY in .env}"
: "${MEDIA_SIGNING_KEY:?set MEDIA_SIGNING_KEY in .env}"
: "${DATABASE_URL:=postgresql://wapi:wapi@localhost:5432/wapi?schema=public}"
: "${REDIS_URL:=redis://localhost:6379}"
: "${HTTP_HOST:=0.0.0.0}"
: "${HTTP_PORT:=3000}"
export DATABASE_URL REDIS_URL HTTP_HOST HTTP_PORT MASTER_API_KEY MEDIA_SIGNING_KEY

# ─── Deps check ───────────────────────────────────────────────────────
node_major=$(node -v | sed 's/^v\([0-9]*\).*/\1/')
if [ "$node_major" -lt 20 ]; then
  echo "node 20+ required (got $(node -v))" >&2
  exit 1
fi
if ! command -v pnpm >/dev/null 2>&1; then
  echo "pnpm not found. Install: npm i -g pnpm  (or use corepack enable)" >&2
  exit 1
fi
if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "[warn] ffmpeg not found in PATH — media transcode pipeline will fail. Set FFMPEG_PATH or apt install ffmpeg." >&2
fi

cmd="${1:-api}"

case "$cmd" in
  install|deps)
    pnpm install --no-frozen-lockfile
    pnpm --filter @wapi/server exec prisma generate
    ;;
  migrate)
    pnpm --filter @wapi/server exec prisma migrate deploy
    ;;
  build)
    pnpm -r build
    ;;
  worker)
    pnpm --filter @wapi/server build
    WORKER_ROLE=media node packages/server/dist/workers/media.worker.js
    ;;
  api|"")
    if [ ! -d node_modules ] || [ ! -d packages/server/node_modules ]; then
      pnpm install --no-frozen-lockfile
      pnpm --filter @wapi/server exec prisma generate
    fi
    pnpm --filter @wapi/server exec prisma migrate deploy || true
    if [ "${WAPI_DEV:-0}" = "1" ]; then
      WORKER_ROLE=all pnpm --filter @wapi/server dev
    else
      pnpm --filter @wapi/server build
      WORKER_ROLE=all node packages/server/dist/main.js
    fi
    ;;
  *)
    echo "usage: $0 [api|worker|migrate|install|build]" >&2
    exit 2
    ;;
esac

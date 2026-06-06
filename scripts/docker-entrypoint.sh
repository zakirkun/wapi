#!/usr/bin/env bash
# Docker entrypoint for wapi. Runs prisma migrate deploy on first start (idempotent),
# then dispatches to api or worker mode.
set -euo pipefail

ROLE="${1:-api}"
shift || true

echo "[wapi] role=$ROLE"

# Wait for DB readiness if WAIT_FOR_DB=1
if [ "${WAIT_FOR_DB:-0}" = "1" ]; then
  echo "[wapi] waiting for database..."
  i=0
  until node -e "
    const { PrismaClient } = require('@prisma/client');
    const c = new PrismaClient();
    c.\$queryRaw\`SELECT 1\`.then(() => process.exit(0)).catch(() => process.exit(1));
  " >/dev/null 2>&1; do
    i=$((i+1))
    if [ $i -gt 60 ]; then
      echo "[wapi] db not reachable after 60s, giving up" >&2
      exit 1
    fi
    sleep 1
  done
  echo "[wapi] db reachable"
fi

# Run migrations on every start (deploy is idempotent + safe).
if [ "${SKIP_MIGRATE:-0}" != "1" ]; then
  echo "[wapi] running prisma migrate deploy..."
  cd /app/packages/server
  npx --no-install prisma migrate deploy || {
    echo "[wapi] migrate deploy failed (may need first migrate dev locally)" >&2
  }
  cd /app
fi

case "$ROLE" in
  api)
    export WORKER_ROLE="${WORKER_ROLE:-api}"
    exec node packages/server/dist/main.js "$@"
    ;;
  worker|media|media-worker)
    export WORKER_ROLE=media
    exec node packages/server/dist/workers/media.worker.js "$@"
    ;;
  all)
    export WORKER_ROLE=all
    exec node packages/server/dist/main.js "$@"
    ;;
  shell|sh)
    exec /bin/bash
    ;;
  *)
    # Treat anything else as a literal command.
    exec "$ROLE" "$@"
    ;;
esac

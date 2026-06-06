# Quickstart — Bare metal

Run WAPI on a VPS, laptop, or anywhere without Docker. You manage your own Postgres, Redis, ffmpeg, and Chromium dependencies.

## Prerequisites

- **Node.js 20+** and **pnpm 9+** (`corepack enable`)
- **PostgreSQL 14+** running and reachable
- **Redis 6+** running and reachable
- **ffmpeg** in `PATH` (for the media pipeline; optional but recommended)
- **Chromium system libraries** — Puppeteer downloads its own Chromium by default; on Linux you typically need `libglib2.0-0`, `libnss3`, `libxkbcommon0`, etc. See the WAPI `Dockerfile` for the apt list, or pass `CHROMIUM_PATH` to use a system Chromium.

## 1. Clone and configure

```bash
git clone https://github.com/zakirkun/wapi.git
cd wapi
cp .env.example .env
```

Edit `.env`:

```bash
# required
MASTER_API_KEY=$(openssl rand -hex 24)
MEDIA_SIGNING_KEY=$(openssl rand -hex 24)
DATABASE_URL=postgresql://wapi:wapi@localhost:5432/wapi?schema=public
REDIS_URL=redis://localhost:6379

# optional but useful
LOG_LEVEL=info
HTTP_PORT=3000
CHROMIUM_HEADLESS=true
WORKER_ROLE=all   # or split api / media in separate processes
```

## 2. Install + migrate + start

```bash
./scripts/run-bare.sh install   # pnpm install + prisma generate
./scripts/run-bare.sh migrate   # prisma migrate deploy
./scripts/run-bare.sh           # build + run API on $HTTP_PORT
```

The launcher checks Node 20+, warns on missing ffmpeg, runs migrations, builds with `tsc`, and starts the API in the foreground.

Check the server is up:

```bash
curl -s http://localhost:3000/healthz
# {"ok":true}
```

For development with auto-reload:

```bash
WAPI_DEV=1 ./scripts/run-bare.sh   # uses tsx --watch
```

## 3. Run the media worker separately (optional)

When you split process roles for production, start the media worker as its own process:

```bash
WORKER_ROLE=media ./scripts/run-bare.sh worker
```

Or:

```bash
WORKER_ROLE=media node packages/server/dist/workers/media.worker.js
```

## 4. Use it

The flow is identical to the Docker quickstart from step 3 onward:

```bash
SESSION=$(curl -s -X POST http://localhost:3000/v1/sessions \
  -H "Authorization: Bearer $MASTER_API_KEY" \
  -d '{"name":"demo"}')
SESSION_ID=$(echo "$SESSION" | jq -r .id)
SESSION_KEY=$(echo "$SESSION" | jq -r .apiKey)

curl -s -X POST "http://localhost:3000/v1/sessions/$SESSION_ID/start" \
  -H "Authorization: Bearer $SESSION_KEY"

curl -s "http://localhost:3000/v1/sessions/$SESSION_ID/qr" \
  -H "Authorization: Bearer $SESSION_KEY" -o qr.png
# scan qr.png with your phone

curl -s -X POST http://localhost:3000/v1/messages/text \
  -H "Authorization: Bearer $SESSION_KEY" \
  -d '{"to":"5511999999999@c.us","body":"hi"}'
```

## 5. Run as a systemd service

WAPI ships unit files in `scripts/`. To install:

```bash
sudo useradd -r -s /usr/sbin/nologin wapi
sudo mkdir -p /opt/wapi
sudo chown wapi:wapi /opt/wapi
sudo rsync -a --delete ./ /opt/wapi/
sudo install -m 644 scripts/wapi.service /etc/systemd/system/wapi.service
sudo install -m 644 scripts/wapi-media.service /etc/systemd/system/wapi-media.service
sudo systemctl daemon-reload
sudo systemctl enable --now wapi.service wapi-media.service
```

Edit `/etc/systemd/system/wapi.service` to point `WorkingDirectory`, `EnvironmentFile`, and `ExecStartPre` to the right paths if you deploy elsewhere.

Logs go to journald:

```bash
sudo journalctl -u wapi -f
sudo journalctl -u wapi-media -f
```

## Common issues

- **Chromium fails to launch** — install missing shared libraries (`ldd $(which chromium)` to find them) or set `CHROMIUM_PATH=/usr/bin/chromium`.
- **`MEDIA_TOO_LARGE`** — bump `MEDIA_MAX_BYTES` in `.env`.
- **Migrations fail** — confirm `DATABASE_URL` works: `psql $DATABASE_URL -c 'select 1'`.
- **Worker doesn't pick up jobs** — confirm `REDIS_URL` is reachable and `WORKER_ROLE` includes `media` or `all`.

## Where to next

- [Anti-ban guide](../guides/anti-ban.md) — tune caps and warmup before sending in volume.
- [Operations / Deployment](../operations/deployment.md) — production checklist.
- [Architecture](../architecture/overview.md) — code map.

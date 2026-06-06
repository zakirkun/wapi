# Dev setup

How to get WAPI running on your local machine for development.

## Prerequisites

- **Node.js 20 LTS** — the current minimum. 22+ also works.
- **pnpm 9+** — `corepack enable` is enough on Node 20+.
- **PostgreSQL 14+** running and reachable.
- **Redis 6+** running and reachable.
- **ffmpeg** in `PATH` (optional but enables the media pipeline).
- **Chromium system libraries** — Puppeteer downloads its own Chromium; on Linux you typically need `libglib2.0-0`, `libnss3`, `libxkbcommon0`, etc. macOS works out of the box. Windows works with the bundled binary.

## Clone

```bash
git clone https://github.com/zakirkun/wapi.git
cd wapi
```

## Install

```bash
pnpm -r install
```

The first install is large — Puppeteer fetches Chromium (~280 MB), Prisma generates a client, and the SDK package types are generated.

## Local services

The simplest local Postgres + Redis is the same Docker Compose used in production, just for the dependencies:

```bash
docker compose up -d postgres redis
```

Or use whatever Postgres/Redis you already have running. Adjust `DATABASE_URL` and `REDIS_URL` accordingly.

## Configure

```bash
cp .env.example .env
```

Edit `.env`:

```bash
NODE_ENV=development
LOG_LEVEL=debug
LOG_FORMAT=pretty
WORKER_ROLE=all
HTTP_PORT=3000

DATABASE_URL=postgresql://wapi:wapi@localhost:5432/wapi
REDIS_URL=redis://localhost:6379

MASTER_API_KEY=$(openssl rand -hex 24)
MEDIA_SIGNING_KEY=$(openssl rand -hex 24)

MEDIA_DIR=./data/media
CHROMIUM_PROFILES_DIR=./data/chromium-profiles

WAPI_DEV=1
```

Both keys must be at least 8 chars; `openssl rand -hex 24` gives you 48 chars.

Save the master key — it's your bootstrap credential for creating sessions.

## Migrate

```bash
cd packages/server
pnpm prisma migrate dev
pnpm prisma generate
cd ../..
```

`prisma migrate dev` creates the database, applies all migrations, and generates the typed client. On first run, `wapi:wapi@localhost` must be a superuser of the `wapi` database (or have `CREATEDB` privilege).

## Run the server

Hot reload via the bare-metal launcher:

```bash
WAPI_DEV=1 ./scripts/run-bare.sh
```

Or directly:

```bash
pnpm --filter @wapi/server dev
```

This uses `tsx --watch` and reloads on every save under `packages/server/src/`. The first start takes a few seconds while Prisma loads and Chromium is checked.

Verify:

```bash
curl -s http://localhost:3000/healthz
# {"ok":true}
curl -s http://localhost:3000/readyz
# {"ok":true,"deps":{"postgres":true,"redis":true}}
```

Swagger UI: <http://localhost:3000/docs>. OpenAPI spec: <http://localhost:3000/openapi.json>.

## Pair a session

Same as the [Quickstart](../getting-started/quickstart-docker.md) from step 3:

```bash
SESSION=$(curl -s -X POST http://localhost:3000/v1/sessions \
  -H "Authorization: Bearer $MASTER_API_KEY" \
  -d '{"name":"dev"}')
SID=$(echo "$SESSION" | jq -r .id)
KEY=$(echo "$SESSION" | jq -r .apiKey)

curl -s -X POST "http://localhost:3000/v1/sessions/$SID/start" \
  -H "Authorization: Bearer $KEY"
curl -s "http://localhost:3000/v1/sessions/$SID/qr" \
  -H "Authorization: Bearer $KEY" -o qr.png
```

Open `qr.png`, scan it with your phone (Settings → Linked Devices → Link a Device).

For dev, use a number you don't mind potentially burning. Anti-ban defaults are conservative, but bugs in code you're writing are not bound by them.

## Run media worker separately (optional)

In a second terminal:

```bash
WORKER_ROLE=media pnpm --filter @wapi/server dev:worker
```

Useful when iterating on the pipeline; the API process stays light.

## Run tests

See [testing.md](testing.md) for the full guide. Quick:

```bash
# unit tests
pnpm test

# integration (postgres + redis via testcontainers)
pnpm test:integration

# end-to-end (requires RUN_E2E=1 and a paired session)
RUN_E2E=1 pnpm test:e2e
```

## Generate / verify OpenAPI spec

```bash
pnpm spec            # regenerate packages/openapi-spec/dist/openapi.json
pnpm sdk:gen         # regenerate SDK types from spec
```

CI runs `scripts/check-spec-drift.ts` and fails the build if either is out of date.

## Common dev pitfalls

- **`Prisma client out of sync`** — re-run `pnpm prisma generate` after a schema change.
- **`port 5432 already in use`** — local Postgres conflict. Stop the host install or change the compose port.
- **Chromium fails to launch** — Linux libs missing. `apt install libglib2.0-0 libnss3 libxkbcommon0 libgbm1 libasound2`.
- **Session keeps reverting to PAIRING** — phone is unlinking the device. Open WhatsApp → Linked Devices → make sure no rogue device is logging it out.
- **Hot reload not picking changes** — confirm `WAPI_DEV=1` and that `tsx --watch` is what's running.

## Editor setup

VS Code:

- Extensions: ESLint, Prisma, Vitest Explorer.
- `tsdk` set to the workspace's TypeScript: cmd-shift-P → "TypeScript: Select TypeScript Version" → "Use Workspace Version".

WebStorm / IntelliJ: enable ESLint, set the TypeScript service to the workspace package.

## Next reading

- [Architecture / overview](../architecture/overview.md) — the mental model.
- [Code map](../architecture/code-map.md) — where each file lives and what it does.
- [testing.md](testing.md) — test layout and how to run subsets.
- [code-style.md](code-style.md) — conventions.

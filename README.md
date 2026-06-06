# WAPI

Self-hostable, multi-session WhatsApp API. REST + outbound webhooks + WebSocket realtime. Built on [`@wppconnect-team/wppconnect`](https://github.com/wppconnect-team/wppconnect).

> Unofficial. Not endorsed by WhatsApp/Meta. Read [docs/reference/legal.md](docs/reference/legal.md) before deploying. WhatsApp can ban any number using automation tools — anti-ban reduces but does not eliminate this risk.

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-20%2B-brightgreen.svg)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/typescript-strict-blue.svg)](https://www.typescriptlang.org)

## Features

- **Multi-session.** One server, N WhatsApp numbers. Each session has its own API key and isolated state.
- **REST API.** `/v1/*` covers sessions, messaging, chats, groups, profile, labels, status, catalog, polls, campaigns, templates, opt-outs, newsletters, communities, media.
- **Outbound webhooks.** HMAC-SHA256 signed, retried with exponential backoff, dead-letter table for replay.
- **WebSocket realtime.** One connection per session, subprotocol or query auth, typed frames, heartbeat + backpressure.
- **Anti-ban.** Sliding-window rate caps (minute/hour/day), per-recipient cooldown, conservative warmup curve for fresh sessions, human mimicry (jitter, typing presence, auto mark-read), burst-fail and I/O ratio guards.
- **Campaigns.** Table-driven bulk messaging. Mustache templates with declared variables, per-target idempotency, pause/resume/cancel, opt-out enforcement.
- **Media pipeline.** Inbound thumbnails (sharp), audio transcode to opus, video transcode to h.264 + faststart. Outbound `?transcode=1` opt-in.
- **OpenAPI 3.1.** Generated from the same Zod schemas the routes use. Spec served at `/openapi.json`, Swagger UI at `/docs`.
- **TypeScript SDK.** `@zakirkun/wapi-sdk` — typed client + `WapiSocket` realtime helper.

## Stack

TypeScript · Hono · Prisma + PostgreSQL · BullMQ + Redis · wppconnect (Chromium) · sharp · ffmpeg · Zod · Vitest.

## Quick start — Docker

```bash
git clone https://github.com/zakirkun/wapi.git
cd wapi
cp .env.example .env

# set MASTER_API_KEY and MEDIA_SIGNING_KEY in .env (>= 8 chars each)
# openssl rand -hex 24 generates good values

docker compose up -d --build
```

Health check:

```bash
curl -s http://localhost:3000/healthz
# {"ok":true}
```

Create a session:

```bash
curl -s -X POST http://localhost:3000/v1/sessions \
  -H "Authorization: Bearer $MASTER_API_KEY" \
  -d '{"name":"demo"}'
```

Full walkthrough: [docs/getting-started/quickstart-docker.md](docs/getting-started/quickstart-docker.md).

## Quick start — Bare metal

Requirements: Node 20+, pnpm 9+, PostgreSQL 14+, Redis 6+, ffmpeg, Chromium system libs.

```bash
git clone https://github.com/zakirkun/wapi.git
cd wapi
cp .env.example .env

./scripts/run-bare.sh install   # pnpm install + prisma generate
./scripts/run-bare.sh migrate   # prisma migrate deploy
./scripts/run-bare.sh           # build + run API
```

Dev mode with hot reload:

```bash
WAPI_DEV=1 ./scripts/run-bare.sh
```

systemd unit at [`scripts/wapi.service`](scripts/wapi.service). Full guide: [docs/getting-started/quickstart-bare-metal.md](docs/getting-started/quickstart-bare-metal.md).

## Process roles

```
WORKER_ROLE=api      HTTP/WS + campaign worker + webhook dispatcher
WORKER_ROLE=media    Media transcode/thumbnail worker only
WORKER_ROLE=all      Both in one process (dev / single-host)
```

Production splits one `api` container and N `media` worker containers, sharing Postgres + Redis + media volume.

## Endpoints (overview)

| Path | Purpose |
|---|---|
| `GET /healthz`, `GET /readyz` | Liveness + readiness |
| `GET /openapi.json`, `GET /docs` | OpenAPI 3.1 + Swagger UI |
| `/v1/sessions/*` | Session lifecycle, QR, anti-ban tuning |
| `/v1/messages/*` | Send text/media/location/contact/list/buttons/poll, edit, delete, react |
| `/v1/chats`, `/v1/groups` | Chat and group management |
| `/v1/webhooks` | Outbound webhook subscriptions + DLQ replay |
| `/v1/campaigns`, `/v1/templates`, `/v1/optouts` | Bulk messaging |
| `/v1/polls/:waId/tally` | Poll aggregation |
| `/v1/newsletters`, `/v1/communities` | Channel + community surfaces |
| `/v1/media-jobs/:id` | Media pipeline status |
| `WS /v1/sessions/:id/ws` | Realtime event stream |

Full reference: [docs/api/README.md](docs/api/README.md).

## SDK

```ts
import { WapiClient, WapiSocket } from "@zakirkun/wapi-sdk";

const wapi = new WapiClient({ baseUrl: "http://localhost:3000", apiKey: "..." });
await wapi.messages.text({ to: "5511999999999@c.us", body: "hello" });

const ws = new WapiSocket({ baseUrl: "ws://localhost:3000", sessionId, apiKey });
ws.on("message.received", m => console.log(m.body));
ws.connect();
```

Guide: [docs/sdk/README.md](docs/sdk/README.md).

## Documentation

Full site under [`docs/`](docs/README.md):

| Path | Content |
|---|---|
| [`docs/getting-started/`](docs/getting-started/) | Overview, concepts, two quickstarts |
| [`docs/guides/`](docs/guides/) | Messaging, webhooks, WebSocket, campaigns, anti-ban, media pipeline, sessions, templates, opt-outs, polls, newsletters & communities |
| [`docs/api/`](docs/api/README.md) | REST endpoint index |
| [`docs/sdk/`](docs/sdk/README.md) | `@zakirkun/wapi-sdk` guide |
| [`docs/architecture/`](docs/architecture/) | Overview, code map, ports & adapters, message flow, anti-ban flow |
| [`docs/operations/`](docs/operations/) | Deployment, monitoring, runbooks, scaling, backup |
| [`docs/reference/`](docs/reference/) | Error codes, env vars, webhook events, legal, changelog |
| [`docs/contributing/`](docs/contributing/) | Dev setup, testing, release, code style |

## Project layout

```
wapi/
├── docker-compose.yml          full stack: postgres + redis + wapi + wapi-media-worker
├── Dockerfile                  multi-stage monorepo build (Chromium + ffmpeg + tini)
├── scripts/
│   ├── run-bare.sh             bare-metal launcher
│   ├── docker-entrypoint.sh    container entrypoint (wait-for-db + migrate + role dispatch)
│   ├── wapi.service            systemd unit (API)
│   └── wapi-media.service      systemd unit (media worker)
├── packages/
│   ├── server/                 @wapi/server — API + workers
│   ├── sdk/                    @zakirkun/wapi-sdk — typed client
│   └── openapi-spec/           generated spec artifact
├── examples/
│   ├── curl/                   01..07-*.{sh,mjs} numbered flows
│   └── bruno/                  Bruno collection
└── docs/                       full documentation site
```

## Examples

```bash
WAPI_MASTER_KEY=$MASTER_API_KEY ./examples/curl/01-create-session.sh demo
./examples/curl/02-start-session.sh
./examples/curl/03-fetch-qr.sh                # writes qr.png — scan with phone
./examples/curl/04-send-text.sh 5511999999999@c.us "hi"
./examples/curl/05-register-webhook.sh https://webhook.site/<id>
./examples/curl/06-create-campaign.sh
node ./examples/curl/07-ws-listen.mjs         # tail realtime events
```

Bruno collection: import `examples/bruno/wapi.json` into Bruno, point env at your local server.

## Tests

```bash
pnpm typecheck      # strict TS across all packages
pnpm test           # unit tier (Vitest)
pnpm test:integration   # postgres + redis via testcontainers
RUN_E2E=1 pnpm test:e2e # gated; requires a paired test session
```

Unit tests run without Postgres or Redis. CI runs `pnpm spec && pnpm sdk:gen && git diff --exit-code` to catch OpenAPI drift.

## Anti-ban defaults

New sessions start with:

| Setting | Default |
|---|---|
| Minute cap | 20 |
| Hour cap | 250 |
| Day cap | 1000 (clamped by warmup) |
| Recipient cooldown | 30s |
| Warmup curve | `[20, 40, 80, 160, 320, 500]` over 6 days |
| Mimicry | jitter ±50%, typing presence 1-3s, auto mark-read |
| Burst-fail | 5 fails / 60s → pause 5 min |
| I/O ratio guard | out/in > 5 (min 50 outbound) → throttle tightened |
| Ban-state | CONFLICT/BANNED → pause 1 year, fire `session.banned` |

Tune per session via `PATCH /v1/sessions/:id/{limits,warmup,mimicry}`. Full model: [docs/guides/anti-ban.md](docs/guides/anti-ban.md).

## Security

- Two key types: master (admin) and per-session (data plane). Bearer auth on every request.
- Webhook bodies signed with HMAC-SHA256 over `<ts>.<rawBody>`.
- Media URLs signed with `MEDIA_SIGNING_KEY` + TTL.
- Idempotency on every send via `(sessionId, idemKey)` unique index.
- No secrets in logs (pino redaction list).

Report security issues privately to the maintainer — see [`docs/contributing/README.md`](docs/contributing/README.md).

## Contributing

Bug reports and PRs welcome.

1. Open an issue describing the change.
2. Fork, branch from `main`.
3. `pnpm typecheck && pnpm test && pnpm spec` must pass.
4. Open a PR with regression tests for fixes, new tests for features.

Conventions: [docs/contributing/code-style.md](docs/contributing/code-style.md). Setup: [docs/contributing/dev-setup.md](docs/contributing/dev-setup.md).

## License

MIT. See [LICENSE](LICENSE).

WAPI bundles or depends on:

- [`@wppconnect-team/wppconnect`](https://github.com/wppconnect-team/wppconnect) — Apache-2.0
- [`@wppconnect-team/wa-js`](https://github.com/wppconnect-team/wa-js) — Apache-2.0
- [Hono](https://hono.dev), [Prisma](https://prisma.io), [BullMQ](https://docs.bullmq.io), [sharp](https://sharp.pixelplumbing.com), [Zod](https://zod.dev), [pino](https://getpino.io)

## Disclaimer

WAPI uses unofficial WhatsApp Web automation. Use violates WhatsApp's Terms of Service. WhatsApp may ban any number at any time. Maintainers accept no liability for account bans, regulatory penalties, or downstream consequences. Read [docs/reference/legal.md](docs/reference/legal.md).

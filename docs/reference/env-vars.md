# Environment variables

Every knob WAPI reads at boot. Validated by Zod in `packages/server/src/env.ts` — invalid types or missing required keys fail fast with a clear message.

## Conventions

- Time durations: `*_MS` are milliseconds, `*_SEC` are seconds.
- Sizes: `*_BYTES` are bytes (no `MB` suffix support — write the integer).
- Bools: `true` / `false` strings.
- URLs: include scheme.
- Secrets: never logged; redacted in `/healthz/debug`.

## Required

| Var | Type | Notes |
|---|---|---|
| `MASTER_API_KEY` | string, ≥8 chars | Admin bearer for `POST /v1/sessions`, etc. |
| `MEDIA_SIGNING_KEY` | string, ≥8 chars | HMAC key for signed media URLs. Lose it → all signed URLs invalid. |
| `DATABASE_URL` | postgres://... | Used by Prisma. Include `?schema=public` if non-default. |
| `REDIS_URL` | redis://... | Single shared connection by default; WAPI internally splits per workload. |

## Process model

| Var | Default | Notes |
|---|---|---|
| `WORKER_ROLE` | `all` | `api` / `media` / `all`. Controls which workloads this process runs. |
| `HTTP_PORT` | `3000` | Hono listens here when role includes `api`. |
| `HTTP_HOST` | `0.0.0.0` | Bind interface. |
| `LOG_LEVEL` | `info` | pino level: `trace`/`debug`/`info`/`warn`/`error`/`fatal`/`silent`. |
| `LOG_FORMAT` | `json` | `json` for prod, `pretty` for dev. |
| `NODE_ENV` | `development` | Sets sensible Prisma/Hono defaults. |
| `SHUTDOWN_GRACE_MS` | `30000` | SIGTERM grace before SIGKILL. |

## Storage

| Var | Default | Notes |
|---|---|---|
| `MEDIA_DIR` | `./data/media` | Where inbound/outbound media bytes live. Mount durable storage in containers. |
| `CHROMIUM_PROFILES_DIR` | `./data/chromium-profiles` | One sub-dir per session. Must persist across restarts. |
| `MEDIA_MAX_BYTES` | `26214400` (25 MB) | Cap on inbound + outbound media payloads. |
| `MEDIA_URL_TTL_SEC` | `3600` | Signed URL lifetime. Bump if you mirror to slow storage. |
| `MEDIA_PUBLIC_BASE_URL` |  | Override host in signed URLs. Default uses request host. |

## Anti-ban defaults

These set the baseline for **new** sessions; per-session values override.

| Var | Default | Notes |
|---|---|---|
| `RL_DEFAULT_MINUTE_CAP` | `20` | Per-session minute cap. |
| `RL_DEFAULT_HOUR_CAP` | `250` | Per-session hour cap. |
| `RL_DEFAULT_DAY_CAP` | `1000` | Per-session day cap. |
| `RL_DEFAULT_RECIPIENT_COOLDOWN_SEC` | `30` | Per-(session,jid) cooldown. |
| `RL_QUEUE_ON_CAP_MAX_MS` | `5000` | Above this → 429 instead of waiting. |
| `WARMUP_ENABLED_DEFAULT` | `true` | Sessions start with warmup on. |
| `WARMUP_CURVE` | `20,40,80,160,320,500` | CSV of daily caps for days 1..N. |
| `MIMICRY_ENABLED_DEFAULT` | `true` | Sessions start with mimicry on. |
| `MIMICRY_JITTER_PCT_DEFAULT` | `50` | ±% jitter on delays. |
| `MIMICRY_TYPING_MIN_MS` | `1000` | Min typing/recording presence duration. |
| `MIMICRY_TYPING_MAX_MS` | `3000` | Max. |
| `BURST_FAIL_THRESHOLD` | `5` | Failures within window → pause. |
| `BURST_FAIL_WINDOW_MS` | `60000` | The window. |
| `BURST_FAIL_PAUSE_MS` | `300000` | Pause duration. |
| `IO_RATIO_THRESHOLD` | `5` | `out/in` above this triggers throttle tightening. |
| `IO_RATIO_MIN_OUTBOUND` | `50` | Don't measure ratio below this many outbound. |
| `IO_RATIO_CHECK_INTERVAL_MS` | `60000` | Cron period for ratio walks. |
| `BAN_PAUSE_MS` | `31536000000` (365d) | Pause length on `CONFLICT`/`BANNED`. |

## Media pipeline

| Var | Default | Notes |
|---|---|---|
| `MEDIA_PIPELINE_ENABLED` | `true` | Master switch. |
| `MEDIA_PIPELINE_MAX_BYTES` | `52428800` (50 MB) | Above this: video thumb only, audio skipped. |
| `MEDIA_JOB_TIMEOUT_MS` | `60000` | Per-job hard cap. |
| `MEDIA_WORKER_CONCURRENCY` | `2` | BullMQ worker concurrency. |
| `FFMPEG_PATH` | (auto) | Override if multiple ffmpeg installs. |
| `FFPROBE_PATH` | (auto) | Override if multiple ffprobe installs. |
| `MEDIA_MIN_FREE_DISK_MULTIPLIER` | `2` | Bail if free < N × input bytes. |

## Webhooks

| Var | Default | Notes |
|---|---|---|
| `WEBHOOK_TIMEOUT_MS` | `10000` | HTTP request timeout per delivery. |
| `WEBHOOK_MAX_ATTEMPTS` | `7` | Including the initial attempt. |
| `WEBHOOK_USER_AGENT` | `wapi-webhook/<version>` | Sent on every delivery. |
| `WEBHOOK_REPLAY_WINDOW_SEC` | `300` | Server-side replay protection on `X-Wapi-Timestamp`. |

## WebSocket

| Var | Default | Notes |
|---|---|---|
| `WS_HEARTBEAT_TIMEOUT_MS` | `90000` | Idle close 4408 if no client frame. |
| `WS_BUFFER_SIZE` | `256` | Outbound queue per connection. |
| `WS_DROP_NONCRITICAL_FIRST` | `true` | Drop `presence.update`/`chat.update` before `message.*`. |

## Chromium / wppconnect

| Var | Default | Notes |
|---|---|---|
| `CHROMIUM_PATH` | (Puppeteer's bundled binary) | Set to use a system Chromium. |
| `CHROMIUM_HEADLESS` | `true` | Set `false` only for local debugging. |
| `CHROMIUM_DISABLE_SANDBOX` | `false` | Required `true` inside some containers. Read your runtime's docs. |
| `GATEWAY_TIMEOUT_MS` | `30000` | Per-call timeout into wppconnect. |
| `GATEWAY_MAX_PARALLEL_PER_SESSION` | `1` | Serialise wppconnect calls per session. Don't change. |

## Database / Redis tuning

| Var | Default | Notes |
|---|---|---|
| `DB_POOL_MIN` | `2` |  |
| `DB_POOL_MAX` | `10` |  |
| `DB_STATEMENT_TIMEOUT_MS` | `30000` | Postgres-level. |
| `REDIS_KEY_PREFIX` | `wapi:` | If you share Redis with other services. |
| `BULLMQ_PREFIX` | `wapi-bull` | Queue key namespace. |

## Dev / test

| Var | Default | Notes |
|---|---|---|
| `WAPI_DEV` | unset | When set, `scripts/run-bare.sh` uses `tsx --watch`. |
| `RUN_E2E` | unset | Enables the E2E test suite. |
| `E2E_FAKE_GATEWAY` | unset | Replace `WppConnectGateway` with a stub for E2E. |

## Optional / future

| Var | Default | Notes |
|---|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | unset | Reserved — not consumed in v2 but accepted at boot. |
| `S3_BUCKET` | unset | Reserved — not consumed in v2. |

## Recommended profiles

### Local dev

```bash
NODE_ENV=development
LOG_LEVEL=debug
LOG_FORMAT=pretty
WORKER_ROLE=all
HTTP_PORT=3000
DATABASE_URL=postgresql://wapi:wapi@localhost:5432/wapi
REDIS_URL=redis://localhost:6379
MASTER_API_KEY=dev-only-not-secret-but-long-enough
MEDIA_SIGNING_KEY=dev-signing-key-also-long-enough
WAPI_DEV=1
```

### Production API container

```bash
NODE_ENV=production
LOG_LEVEL=info
LOG_FORMAT=json
WORKER_ROLE=api
HTTP_PORT=3000
DATABASE_URL=postgresql://wapi:***@db.internal:5432/wapi
REDIS_URL=redis://redis.internal:6379
MASTER_API_KEY=$(openssl rand -hex 24)
MEDIA_SIGNING_KEY=$(openssl rand -hex 24)
MEDIA_DIR=/var/lib/wapi/media
CHROMIUM_PROFILES_DIR=/var/lib/wapi/chromium
SHUTDOWN_GRACE_MS=45000
```

### Production media worker container

```bash
NODE_ENV=production
LOG_LEVEL=info
LOG_FORMAT=json
WORKER_ROLE=media
DATABASE_URL=...
REDIS_URL=...
MEDIA_DIR=/var/lib/wapi/media          # same volume as api
MEDIA_SIGNING_KEY=...                   # same value as api
MEDIA_WORKER_CONCURRENCY=4
```

## Where to next

- [Operations / Deployment](../operations/deployment.md) — full stack with these vars.
- [`reference/error-codes.md`](error-codes.md) — many of these vars affect timeouts that surface as 5xx.

# Changelog

All notable changes to WAPI live here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and dates are ISO-8601.

## [Unreleased]

## [v2.0.0] — 2026-06-06

The "stand-alone runner + anti-ban + docs" release.

### Added

**Standalone runner**

- Multi-stage `Dockerfile` bundling Chromium and ffmpeg.
- `docker-compose.yml` with `postgres`, `redis`, `wapi`, `wapi-media-worker` services.
- `scripts/run-bare.sh` for bare-metal install/migrate/build/run.
- `scripts/wapi.service` and `scripts/wapi-media.service` for systemd.
- `WORKER_ROLE=api|media|all` to split process roles.
- `scripts/docker-entrypoint.sh` with wait-for-db + Prisma `migrate deploy` + role dispatch.

**Anti-ban**

- `IRateLimiter` port + Redis sliding-window adapter (`infra/antiban/redis-rate-limiter.ts`).
- Per-session `minuteCap`, `hourlyCap`, `dailyCap`, `recipientCooldownSec`.
- `WarmupService` with default curve `[20, 40, 80, 160, 320, 500]` over 6 days, per-session override.
- `MimicryService` (jitter, typing/recording presence, auto mark-read).
- `GuardService` for burst-fail (5 fails / 60s → 5min pause), I/O ratio (out/in > 5 with min 50 outbound → throttle tightening), ban-state (CONFLICT/BANNED → 1y pause).
- New session columns: `minuteCap`, `hourlyCap`, `dailyCap`, `recipientCooldownSec`, `warmupEnabled`, `warmupStartedAt`, `warmupOverride`, `mimicryEnabled`, `jitterPct`, `pausedUntil`, `pausedReason`.
- `RATE_LIMITED` and `SESSION_PAUSED` HTTP error codes.
- `session.paused`, `session.resumed`, `session.banned`, `session.throttled` webhook events.

**WhatsApp features**

- Full table-driven campaigns: `Campaign`, `CampaignTarget`, idempotency via `cmp:<campaignId>:<targetId>`.
- `Template` model with Mustache rendering and variable validation.
- Per-session `OptOut` + `OptOutKeyword` with default keywords (`stop`, `unsubscribe`, `cancelar`, `sair`).
- `Newsletter` and `Community` models with full REST surface.
- `MessageEdit` append-only history; new `Message.hasEdits` column.
- `PollVote` upsert per voter; tally endpoint at `/v1/polls/:waId/tally`.
- View-once tracking via `Message.isViewOnce` and `Message.viewedAt`.
- `MediaJob` model + BullMQ `wapi-media` queue + `media.worker.ts` for thumbnails (sharp), audio transcode (opus), video transcode (h264 + faststart).

**Realtime**

- `IWsServer` port + Hono `createNodeWebSocket` adapter at `/v1/sessions/:id/ws`.
- Subprotocol auth (`bearer.<key>, wapi.v1`) preferred, `?token=` fallback.
- `subscribe`/`unsubscribe`/`ping` client ops; `welcome`/`event`/`qr`/`status`/`pong`/`error` server ops.
- Heartbeat (30s ping, 90s timeout → close 4408).
- Outbound buffer 256 with non-critical drop policy; close 4413 on critical overflow.

**Developer experience**

- pnpm workspace monorepo (`packages/server`, `packages/sdk`, `packages/openapi-spec`).
- Hybrid OpenAPI: zod-to-openapi registry walked at boot, served at `/openapi.json`, mirrored in Swagger UI at `/docs`.
- `scripts/check-spec-drift.ts` to fail CI on unsynced specs.
- `@zakirkun/wapi-sdk` package with typed fetch client, ergonomic helpers, and `WapiSocket` WS helper.
- Curl example scripts under `examples/curl/`.
- Bruno collection under `examples/bruno/`.
- Documentation site under `docs/` (this site).

### Changed

- `MessagingService.send` now runs the full anti-ban pipeline (pause guard → rate limiter → mimicry).
- `InboundEventService.onMessage` runs opt-out keyword auto-add, edit history append, poll vote upsert, view-once flag, media pipeline enqueue.
- `Container` adds dedicated Redis connection for anti-ban (separate from BullMQ/webhook).
- Webhook delivery dispatcher mirrors retry curve `[0, 1m, 5m, 30m, 2h, 12h, 24h]` with explicit `webhook.delivery.failed` self-event on transition to DEAD.

### Out of scope (deferred)

Multi-tenant, OCR, Admin UI, Server-Sent Events, OpenTelemetry exporter, S3/MinIO media store, worker-per-session, GraphQL, API key bcrypt hashing.

---

## [v1.0.0] — 2026-05-22

Initial release.

### Added

- Hono HTTP server, Prisma + PostgreSQL data layer, wppconnect gateway behind `IWppGateway`.
- Multi-session model: master API key + per-session API keys.
- REST surface: sessions, messages (text/media/location/contact/list/buttons/poll), chats, groups, profile, labels, status, catalog, webhooks, media.
- Outbound webhooks with HMAC-SHA256 signing and BullMQ-backed retry queue.
- Filesystem media store with signed URLs (HMAC + TTL).
- Per-session p-queue throttle around wppconnect calls.
- Idempotency on send via `(sessionId, idemKey)` unique index on `Message`.
- Vitest unit suite, integration suite via testcontainers, gated E2E.

---

## Versioning policy

We follow [SemVer](https://semver.org/):

- **Major** — breaking REST/WS contract changes, breaking schema changes that need a migration step beyond `prisma migrate deploy`, removed env vars.
- **Minor** — new endpoints, new event types, new env vars with sane defaults, new optional request fields.
- **Patch** — bug fixes, doc fixes, dependency bumps with no behavior change.

Schema migrations are always additive within a major. Removing a column or constraint waits for the next major release.

## Upgrading

Each major release ships an upgrade note here. v1 → v2:

1. Stop all WAPI processes.
2. Back up the database (`pg_dump`).
3. `git pull` and `pnpm -r install`.
4. `cd packages/server && pnpm prisma migrate deploy`.
5. Add new env vars (see [`reference/env-vars.md`](env-vars.md)) — they all have safe defaults so an empty `.env` still boots.
6. `pnpm typecheck && pnpm test`.
7. Restart with `WORKER_ROLE=all` for dev or split api / media for prod.
8. Existing sessions keep working; warmup is enabled by default for new sessions only (existing ones are treated as `warmupStartedAt = createdAt`, so most jump straight to the cap-uncapped state).

No breaking REST changes between v1 and v2 — every v1 endpoint and event still works. v2 only adds.

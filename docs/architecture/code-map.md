# Code map

A guided tour of `packages/server/src/`. Read this once and you'll know where to look for any feature.

```
packages/server/src/
├── main.ts                       process entry — env, container, http server, signals
├── env.ts                        zod-validated env loader
├── container.ts                  DI: builds adapters, wires services
├── http/                         REST + WS surface
│   ├── server.ts                 Hono app, middleware, route mounting, /openapi.json
│   ├── middleware/               auth, error, request-id, body-raw
│   ├── routes/                   one file per resource
│   ├── schemas/                  zod schemas, shared between routes and OpenAPI
│   └── ws/                       WS upgrade handler
├── services/                     orchestration; no Prisma/wppconnect imports
│   ├── messaging.service.ts
│   ├── session.service.ts
│   ├── campaign.service.ts
│   ├── template.service.ts
│   ├── optout.service.ts
│   ├── newsletter.service.ts
│   ├── community.service.ts
│   ├── media.service.ts
│   ├── media-pipeline.service.ts
│   ├── webhook.service.ts
│   └── inbound-event.service.ts
├── core/
│   ├── ports/                    interfaces only — no implementations
│   │   ├── repos.ts              I*Repo for every Prisma model
│   │   ├── wpp-gateway.ts
│   │   ├── media-store.ts
│   │   ├── media-pipeline-queue.ts
│   │   ├── rate-limiter.ts
│   │   ├── ws-server.ts
│   │   └── webhook-queue.ts
│   ├── errors.ts                 typed error hierarchy + codes
│   └── ids.ts                    cuid + delivery uuid helpers
├── infra/                        adapters
│   ├── repos/                    Prisma impl per port
│   ├── wpp/                      wppconnect gateway + token store + throttle
│   ├── media/                    fs-media-store
│   ├── antiban/                  redis rate limiter + warmup/guard/mimicry services
│   ├── queue/                    BullMQ webhook + campaign + media queues
│   ├── ws/                       Hono ws server adapter
│   ├── openapi/                  zod-to-openapi registry
│   ├── eventbus/                 in-process domain event bus
│   └── webhook/                  HMAC signer + dispatcher
└── workers/                      standalone process entrypoints
    ├── media.worker.ts           ffmpeg + sharp
    └── campaign.worker.ts        per-target dispatcher
```

## Boot path

`main.ts` does five things:

1. Loads env via `env.ts` (Zod-validated).
2. Constructs the **container** — Postgres pool, Redis connections, gateway, repos, services, queues.
3. Boots the **HTTP server** if `WORKER_ROLE` includes `api`.
4. Starts the **media worker** if `WORKER_ROLE` includes `media`.
5. Installs SIGTERM/SIGINT handlers for graceful shutdown.

The container is the only file that imports both `services/` and `infra/`. Everywhere else, the dependency graph stays one-way.

## HTTP layer

### `http/server.ts`

Builds the Hono app, attaches global middleware (request-id, auth, error mapper), mounts every route bundle, and registers the OpenAPI handler at `/openapi.json` and Swagger UI at `/docs`. The WS upgrade is wired here too — Hono's `createNodeWebSocket({ app })` returns an `upgradeWebSocket` factory that route files use.

### `http/routes/`

One file per resource: `sessions.ts`, `messages.ts`, `chats.ts`, `groups.ts`, `webhooks.ts`, `campaigns.ts`, `templates.ts`, `optouts.ts`, `newsletters.ts`, `communities.ts`, `polls.ts`, `media.ts`, `media-jobs.ts`, `ws.ts`.

Each file exports two things:

```ts
export function messagesRouter(deps: HttpDeps): Hono { /* ... */ }
export function register(reg: OpenAPIRegistry) { /* ... */ }
```

Routes are pure HTTP plumbing: parse zod, call a service method, map exceptions to HTTP via the error middleware. No business logic, no Prisma calls.

### `http/middleware/`

- `auth.ts` — pulls `Authorization: Bearer ...`, resolves master vs session, attaches `c.var.session`.
- `error.ts` — maps `WapiError` subclasses to HTTP status + JSON body using `ErrorResponseSchema`.
- `request-id.ts` — sets `X-Request-Id` header and child logger.
- `body-raw.ts` — keeps `c.var.rawBody` for webhook handlers that need raw bytes.

### `http/schemas/`

Zod schemas reused across routes and OpenAPI. `common.ts` holds `JidSchema`, `ErrorResponseSchema`, pagination envelopes. Every route file pulls from here.

## Services

Each service:

- Constructs from explicit deps (no globals).
- Returns plain DTOs — never Prisma rows directly.
- Throws `WapiError` subclasses; never returns error tuples.

The most-touched services:

- **`messaging.service.ts`** — every send goes through `MessagingService.send()`. Orchestrates anti-ban → idempotency check → persist PENDING → gateway dispatch → status update → emit event. Used by direct sends and campaign worker.
- **`session.service.ts`** — create / start / stop / pause / resume; updates session metadata (caps, warmup, mimicry).
- **`campaign.service.ts`** — campaign + target CRUD, lifecycle transitions, totals recompute, dispatch fan-out.
- **`media-pipeline.service.ts`** — enqueues jobs based on inbound type; sync await for outbound `?transcode=1`.
- **`inbound-event.service.ts`** — single entry point for every event the gateway emits. Persists, applies opt-out keyword check, fires webhooks, emits to event bus.
- **`webhook.service.ts`** — register / list / update / delete; redeliver-dead.

## Core

### `core/ports/`

The contracts. Each port is small and intent-revealing. Examples:

```ts
// repos.ts (excerpt)
export interface ISessionRepo {
  byId(id: string): Promise<Session | null>;
  byApiKey(key: string): Promise<Session | null>;
  setStatus(id: string, status: SessionStatus, reason?: string): Promise<void>;
  setPause(id: string, until: Date | null, reason: string | null): Promise<void>;
  setLimits(id: string, limits: SessionLimits): Promise<void>;
  setWarmup(id: string, cfg: WarmupConfig): Promise<void>;
  setMimicry(id: string, cfg: MimicryConfig): Promise<void>;
}

// rate-limiter.ts
export interface IRateLimiter {
  acquire(sessionId: string, jid: string, opts?: RateOpts): Promise<RateCheckResult>;
  inspect(sessionId: string): Promise<RateInspection>;
  reset(sessionId: string): Promise<void>;
}

// wpp-gateway.ts (excerpt)
export interface IWppGateway {
  start(sessionId: string): Promise<void>;
  stop(sessionId: string): Promise<void>;
  sendText(sessionId: string, to: string, body: string, opts?: SendOpts): Promise<{ waId: string }>;
  // ...
  on<E extends keyof GatewayEvents>(event: E, fn: (data: GatewayEvents[E]) => void): void;
}
```

### `core/errors.ts`

A small typed error hierarchy. Every thrown error carries a stable `code` string that the HTTP middleware mirrors into the response body. New errors are added here, mapped in `error.ts`, listed in [`reference/error-codes.md`](../reference/error-codes.md).

## Infra adapters

### `infra/repos/`

One file per port. Thin Prisma layer; no business logic. The `toRow` and `toDomain` mappers convert between Prisma's snake_case nullable model and the strict domain types in `core/`.

### `infra/wpp/gateway.ts`

`WppConnectGateway implements IWppGateway`. Owns a `SessionManager` that holds Chromium instances per session id, registers wppconnect listeners, and translates events into the domain `GatewayEvents` shape. The custom `PgTokenStore` lives in the same folder and persists wppconnect's auth blob to Postgres so restarts skip re-pairing.

`infra/wpp/throttle.ts` — per-session p-queue keeping wppconnect calls serialised. The anti-ban rate limiter sits *before* this; the queue absorbs the cooldown wait without blocking other sessions.

### `infra/antiban/`

- `redis-rate-limiter.ts` — sorted-set sliding window with `ZADD/ZCOUNT/ZREMRANGEBYSCORE`. Reads/writes counters, TTL on the sorted sets ~= window.
- `warmup.service.ts` — `DEFAULT_CURVE = [20, 40, 80, 160, 320, 500]`. `computeCap()` clamps below `session.dailyCap` and respects per-session overrides.
- `mimicry.service.ts` — `jitter()`, `typingPresence()`, `autoMarkRead()`. Pure timing helpers; no I/O beyond gateway calls.
- `guard.service.ts` — `reportFailure / reportSuccess / reportOutbound / reportInbound / checkIoRatio / onSessionStatus`. Holds the burst-fail counter (in-memory) and triggers `setPause` via `ISessionRepo`.

### `infra/queue/`

`webhook-queue.ts`, `campaign-queue.ts`, `media-queue.ts`. All use BullMQ with the same Redis connection. Each module exports both a producer (used by services) and a worker registration function (used by `main.ts` based on role).

### `infra/ws/ws-server.ts`

Owns the connection registry: `Map<sessionId, Set<Conn>>`. Subscribes to the domain event bus on boot; for every event, finds the right session set, applies per-conn `subscribe/unsubscribe` filters, fans out. Heartbeats and close codes live here too.

### `infra/openapi/registry.ts`

A wrapper around `@asteasolutions/zod-to-openapi`. `buildOpenApi()` walks every route file, calls each `register(reg)`, and returns the OpenAPI 3.1 doc. Served at `/openapi.json`. The committed spec lives in `packages/openapi-spec/dist/openapi.json` for SDK generation; CI checks for drift.

### `infra/eventbus/event-bus.ts`

A typed in-process pub/sub. `DomainEvents` is the discriminated union of every fact a service can publish. Adapters and services subscribe with `bus.on('message.received', fn)`. Rule of thumb: anything that should reach a webhook **and** a WS consumer goes through here.

### `infra/webhook/`

`signer.ts` — HMAC over `<ts>.<rawBody>`. `dispatcher.ts` — pulls jobs off `wapi-webhooks`, signs, posts, classifies response. The retry curve `[0, 1m, 5m, 30m, 2h, 12h, 24h]` is configured here.

## Workers

### `workers/media.worker.ts`

Standalone entrypoint. Builds a slim container (no HTTP, no WS), opens the BullMQ worker against `wapi-media`, runs ffmpeg/sharp, writes outputs through `IMediaStore`, updates `MediaJob`. Concurrency from `MEDIA_WORKER_CONCURRENCY`. Graceful shutdown drains in-flight jobs.

### `workers/campaign.worker.ts`

Runs in-process with the API. Per-target dispatcher: opt-out check → render → call `MessagingService.send()` with idemKey. Lives next to the API on purpose — they share the same anti-ban path and Mustache renderer.

## Tests

Mirror layout under `packages/server/tests/`:

```
tests/
├── unit/                test one service or one adapter; deps are doubles
├── integration/         testcontainers postgres + redis
└── e2e/                 RUN_E2E=1; real gateway path with a fake WhatsApp peer
```

Vitest. The unit tier is most of the suite — services double their ports. Integration covers the queue + DB combinations; E2E proves the wppconnect bridge end-to-end.

## Adding a feature — quick recipe

1. Add a Prisma model (or columns) in `prisma/schema.prisma`. Migrate.
2. Add the port in `core/ports/repos.ts` (or new file).
3. Implement the adapter in `infra/repos/<name>.repo.ts`.
4. Write the service in `services/<name>.service.ts`. No infra imports.
5. Add zod schemas in `http/schemas/<name>.ts`.
6. Add the route file in `http/routes/<name>.ts` exporting both `<name>Router(deps)` and `register(reg)`.
7. Wire it in `container.ts` and mount it in `http/server.ts`.
8. Add tests under `tests/unit/<name>.service.test.ts` and (if it touches DB/queue) `tests/integration/<name>.flow.test.ts`.
9. Run `pnpm spec && pnpm sdk:gen && pnpm typecheck && pnpm test`.

## Where to next

- [Ports & adapters](ports-and-adapters.md) — the interface catalogue.
- [Message flow](message-flow.md) — inbound and outbound paths.
- [Contributing / dev setup](../contributing/dev-setup.md) — running it locally.

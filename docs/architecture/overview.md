# Architecture overview

WAPI is a Node service that wraps WhatsApp Web behind a clean REST API + WebSocket + outbound webhooks. This page is the 30-minute tour of how the pieces fit. For depth, follow the links into [code map](code-map.md), [ports & adapters](ports-and-adapters.md), [message flow](message-flow.md), and [anti-ban flow](anti-ban-flow.md).

## Goals that shape the design

- **Single tenant, multi session.** One process owns N WhatsApp sessions. No org/user model in core.
- **Replaceable edges.** wppconnect, Postgres, Redis, ffmpeg, the filesystem media store — every external dependency sits behind a port. Swap one without touching services.
- **Safe by default.** Anti-ban is in the send path, not a tunable extra. Rate limits, warmup, and mimicry stack automatically.
- **Operable.** Process roles split (api / media / all). Graceful shutdown drains queues. Bun-free, plain Node.
- **Typed end-to-end.** Zod at the HTTP boundary, Prisma in the data layer, OpenAPI generated from the same Zod schemas.

## High-level components

```mermaid
flowchart TB
  subgraph Process["Node process — WORKER_ROLE"]
    HTTP[Hono HTTP server<br>+ WebSocket upgrade]
    SVC[Service layer<br>messaging · session · campaign<br>media · webhook · template · optout]
    PORTS[(Ports)]
    REPO[Prisma repos]
    GW[wppconnect gateway]
    QUEUE[BullMQ queues<br>webhooks · campaigns · media]
    AB[Anti-ban<br>rate limiter · warmup · mimicry · guard]
    BUS[Domain event bus]
  end
  PG[(PostgreSQL)]
  RD[(Redis)]
  WA[(WhatsApp Web)]
  WHK[Your webhook URL]
  WS[WebSocket consumer]

  HTTP --> SVC
  SVC --> PORTS
  PORTS --> REPO
  PORTS --> GW
  PORTS --> QUEUE
  PORTS --> AB
  REPO --> PG
  QUEUE --> RD
  AB --> RD
  GW --> WA
  GW --> BUS
  BUS --> SVC
  SVC --> QUEUE
  QUEUE --> WHK
  BUS --> HTTP
  HTTP --> WS
```

- **HTTP server** (Hono) — owns the REST surface and WS upgrade.
- **Service layer** — orchestrates business logic. Stateless. Talks to ports.
- **Ports** — interface contracts in `core/ports/`. Names start with `I` (`IWppGateway`, `IMediaStore`, `IRateLimiter`, etc.).
- **Adapters** — `infra/` implementations: Prisma repos, wppconnect gateway, BullMQ queues, Redis rate limiter, fs media store.
- **Domain event bus** — in-process pub/sub. Every adapter that produces facts (gateway, services) publishes here; consumers (WS server, webhook dispatcher, campaign worker) subscribe.

## Process model

```
WORKER_ROLE=all      api server + media worker + campaign worker  (default for dev)
WORKER_ROLE=api      api server + campaign worker
WORKER_ROLE=media    media worker only (no HTTP listener)
```

Production usually splits one `api` container and one or more `media` containers. They share Postgres + Redis. The campaign worker stays in-process with the API because it leans on the same per-session anti-ban queue and Mustache renderer the API uses.

```mermaid
flowchart LR
  subgraph api[api container]
    A1[HTTP/WS]
    A2[Campaign worker]
  end
  subgraph media[media container × N]
    M1[Media worker]
  end
  PG[(Postgres)]
  RD[(Redis)]
  api --> PG
  api --> RD
  media --> PG
  media --> RD
```

## Layering

```
http/      ← routes, schemas, middleware, error mappers
services/  ← orchestration: business rules, no infra knowledge
core/
  ports/   ← interfaces
  errors.ts
infra/     ← Prisma, wppconnect, BullMQ, Redis, sharp, ffmpeg adapters
workers/   ← standalone entry points (media, campaign starter)
```

Rules:

- `http/` may import from `services/` and `core/`. Never from `infra/`.
- `services/` may import from `core/`. Never from `infra/` or `http/`.
- `infra/` implements `core/ports/` interfaces. Never imports from `services/` or `http/`.
- The container in `container.ts` is the only place that wires concrete adapters into services.

This is hexagonal/ports-and-adapters. Reasoning is one-way; tests double the ports without booting wppconnect or Postgres.

## Data flow — outbound text send

```mermaid
sequenceDiagram
  participant C as Client
  participant H as HTTP route
  participant M as MessagingService
  participant AB as Anti-ban (RL+Warmup+Guard+Mimicry)
  participant DB as Prisma (Message)
  participant G as IWppGateway
  participant WA as WhatsApp Web
  participant BUS as DomainEvents
  participant W as Webhook queue

  C->>H: POST /messages/text
  H->>M: send(text)
  M->>AB: pause? cap? cooldown?
  AB-->>M: ok / 429 / 503
  M->>AB: typing presence (jitter)
  M->>DB: persist Message PENDING + idemKey
  M->>G: sendText
  G->>WA: wppconnect call
  WA-->>G: SENT/ack
  G-->>M: { waId }
  M->>DB: update SENT, waId
  M->>BUS: message.sent
  BUS->>W: enqueue webhook delivery
  M-->>H: 200 { id, waId, status }
```

For the inbound path see [message-flow.md](message-flow.md).

## Where state lives

| State | Storage | Why |
|---|---|---|
| Sessions, tokens, messages, chats, contacts, groups, webhooks, campaigns | PostgreSQL | Strong consistency, relational queries |
| Media bytes | Local fs (`MEDIA_DIR`) | Cheap, fast, signed URLs without round-trip |
| Webhook delivery queue, campaign jobs, media jobs | Redis (BullMQ) | At-least-once with backoff |
| Anti-ban counters | Redis | Atomic sliding window via sorted sets |
| Chromium per-session profile | Local fs (`CHROMIUM_PROFILES_DIR`) | Required by wppconnect for re-auth |

No state in the Node heap that isn't reconstructable from these stores. Restart-safe by design.

## Failure model

- **Crash mid-send.** `Message.status=PENDING` rows are reconciled on boot via `MessagingService.reconcilePending` — query waId from gateway, then transition.
- **Gateway dies.** Session moves to `DISCONNECTED`; sends return 503 until `start` brings it back. No silent send loss.
- **Redis dies.** Webhook deliveries stop dispatching; queue rebuilds on reconnect. BullMQ persists job state on disk if AOF is enabled.
- **Postgres dies.** API returns 503. No partial writes — Prisma transactions wrap each write path.
- **Disk full on `MEDIA_DIR`.** Media writes fail; pipeline skips with `DISK_LOW`; existing reads still work.

## What WAPI is not

- Not multi-tenant. One master key per process. Build a control plane upstream if you need orgs.
- Not S3-backed. Local fs only. Mount durable storage in containers.
- Not OpenTelemetry-instrumented out of the box. Logs (pino) only. Add OTEL via env-controlled exporter if you need traces.
- Not horizontally scalable for the API tier (yet). One API process owns its sessions; sticky load balancing and a session router are out of scope for v2.

## Where to next

- [Code map](code-map.md) — file-by-file tour of `packages/server/src/`.
- [Ports & adapters](ports-and-adapters.md) — the interface contracts and their adapters.
- [Message flow](message-flow.md) — inbound and outbound paths in detail.
- [Anti-ban flow](anti-ban-flow.md) — the three layers, in order, with timing.

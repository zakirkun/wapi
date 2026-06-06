# Overview

This page explains what WAPI does and how it fits together at a glance. Read [Concepts](concepts.md) next for the mental model, or jump to a [Quickstart](quickstart-docker.md).

## What WAPI does

You give WAPI a Postgres URL, a Redis URL, and a master API key. It exposes:

- **REST API** at `/v1/*` — sessions, messaging, chats, groups, profile, labels, status, catalog, campaigns, templates, opt-outs, polls, webhooks, media.
- **WebSocket** at `/v1/sessions/:id/ws` — typed realtime events with subprotocol or query auth.
- **Outbound webhooks** — registered per session, signed with HMAC-SHA256, retried on failure with exponential backoff and a dead-letter table.
- **Media pipeline** — transcode audio to opus, video to H.264 + faststart, generate thumbnails via sharp, all behind a BullMQ worker queue.
- **Campaign engine** — templated bulk messaging with per-target idempotency, pause/resume/cancel, and built-in opt-out enforcement.
- **Anti-ban** — sliding-window rate caps (minute / hour / day), conservative warmup curve for fresh sessions, per-recipient cooldown, human mimicry (jitter, typing presence, auto mark-read), burst-fail and I/O ratio guards.

You connect a real WhatsApp number to a session by scanning a QR code, then send and receive messages over the API just like you would with the official Cloud API — but on your own server.

## High-level architecture

```mermaid
flowchart LR
  Client[Your apps]
  WS[WebSocket consumer]
  WHK[Your webhook URL]
  WAPI[WAPI server]
  Worker[Media worker]
  PG[(PostgreSQL)]
  RD[(Redis)]
  WA[WhatsApp Web]

  Client -->|REST + bearer key| WAPI
  WAPI -->|/v1/.../ws| WS
  WAPI -.->|HMAC POST| WHK

  WAPI <--> PG
  WAPI <--> RD
  Worker <--> RD
  Worker <--> PG

  WAPI -->|Puppeteer| WA
  WA -->|inbound msg/ack/state| WAPI
```

- **WAPI server** runs the HTTP + WebSocket interface, owns the Chromium-backed wppconnect sessions, dispatches outbound webhooks, and runs campaign workers.
- **Media worker** is the same image with `WORKER_ROLE=media`. It pulls jobs off the `wapi-media` BullMQ queue, runs ffmpeg or sharp, and writes outputs back to the media store.
- **PostgreSQL** stores sessions, tokens, messages, chats, contacts, groups, webhooks, deliveries, campaigns, templates, opt-outs, media jobs, and more.
- **Redis** runs BullMQ queues (webhook delivery, campaigns, media pipeline) and anti-ban counters.

## Process model

By default, the API and media worker run inside the same Node process (`WORKER_ROLE=all`). For production, split them: API on one container, media worker on another. The campaign worker always runs inline with the API process and uses the same per-session throttle queue as outbound message sends.

## Single-tenant by design

WAPI does not have organizations or users. One server has one master API key (admin) plus per-session API keys (data plane). If you need multi-tenancy, run multiple WAPI instances or build an upstream control plane that creates sessions.

## Where to next

- [Concepts](concepts.md) — sessions, JIDs, webhooks, campaigns, anti-ban knobs.
- [Quickstart — Docker](quickstart-docker.md) — get a working pair in five minutes.
- [Architecture](../architecture/overview.md) — code map, layering, ports/adapters.

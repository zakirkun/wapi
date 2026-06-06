# Scaling

How to grow a WAPI deployment as your session count and message volume increase. Tradeoffs are explicit — there's no magic horizontal scaling for the API tier in v2.

## What scales horizontally, what doesn't

| Component | Scales horizontally? | Why |
|---|---|---|
| API + Chromium | **No** (in v2) | One Chromium per session per host. Two API processes claiming the same session → `CONFLICT`. |
| Media worker | **Yes** | Stateless. N replicas pull from the same `wapi-media` queue. |
| Campaign worker | Tied to API | Runs in-process with API on purpose (shares anti-ban path). |
| Webhook dispatcher | Tied to API | Same reason. |
| Postgres | Yes (read replicas) | Standard Postgres scaling. WAPI uses one writer. |
| Redis | No (single node recommended) | BullMQ doesn't shard cleanly across cluster. |

The single-API constraint is the load-bearing rule. Plan around it.

## Vertical first

Before splitting, scale up. A 16 vCPU / 32 GB host runs 20 sessions comfortably with moderate volume. A 32 vCPU / 64 GB host doubles that. The Chromium-per-session memory cost is the binding constraint.

```
Sessions × ~400MB RAM  + Postgres + Redis + headroom = host RAM
Sessions × 0.3 vCPU    + media workers + headroom    = host vCPU
```

Examples:

| Host | Sessions | Notes |
|---|---|---|
| 4 vCPU / 8 GB | 5-8 | dev / SMB |
| 8 vCPU / 16 GB | 10-15 | typical small fleet |
| 16 vCPU / 32 GB | 20-30 | production single-host |
| 32 vCPU / 64 GB | 40-60 | upper bound on a single Chromium fleet |

Above 60 sessions you're better off splitting deployments — Chromium fleet management at that scale gets fragile.

## Splitting deployments

To go past one host, run multiple WAPI deployments — each owns a disjoint set of sessions, has its own DB and Redis, sits behind its own URL.

```mermaid
flowchart LR
  CTRL[Your control plane / router]
  W1[WAPI deployment A<br>sessions 1..30]
  W2[WAPI deployment B<br>sessions 31..60]
  W3[WAPI deployment C<br>sessions 61..90]

  CTRL --> W1
  CTRL --> W2
  CTRL --> W3
```

Your control plane decides which session lives on which deployment. Sessions are pinned (no rebalancing in v2 — moving a session means re-pairing).

A control plane can be as simple as:

```
session_id → deployment_url    # static config
session_id → master_api_key    # one master per deployment
```

This is the model for multi-tenancy too: one tenant per deployment.

## Splitting media workers

The first thing to scale on any non-trivial deployment is the media worker tier. Set `WORKER_ROLE=media` on a separate container (or set of containers) with its own concurrency.

```yaml
services:
  wapi:
    environment: { WORKER_ROLE: api }
  wapi-media-worker:
    environment:
      WORKER_ROLE: media
      MEDIA_WORKER_CONCURRENCY: "4"
    deploy: { replicas: 4 }
```

Concurrency math: 1 vCPU per ffmpeg invocation, plus a small overhead. Replicas × concurrency = peak parallel jobs.

Watch `wapi-media:wait` queue depth (see [Monitoring](monitoring.md)). Drain rate should keep up with arrival rate. If `wait` keeps climbing during peak hours, add replicas.

## Database sizing

WAPI's hot tables:

| Table | Growth driver |
|---|---|
| `Message` | Inbound + outbound throughput. Largest. |
| `MessageEdit` | Edit rate (small). |
| `WebhookDelivery` | Outbound webhook attempts. Two rows for every event × every webhook. |
| `CampaignTarget` | One row per recipient per campaign. |
| `MediaJob` | One row per pipeline job. |

Rough size at steady state per session, per day:

```
~3000 messages × 1.5 KB     ~  4.5 MB
~3000 webhook deliveries × 2 KB ~ 6 MB
campaigns: variable
media bytes: filesystem, not DB
```

A 30-session deployment at 3000 msg/session/day produces ~135 MB/day in Postgres. Over a year, ~50 GB. Plan storage with this in mind, plus prune old `Message` and `WebhookDelivery` rows beyond retention (see [Backup](backup.md)).

Read replicas help only if you have heavy `GET /v1/messages` traffic. Most WAPI installs don't — webhooks and WS push events to consumers, so history queries are infrequent.

## Redis sizing

Mostly negligible. The big consumer is BullMQ: one job per webhook delivery, one job per campaign target, one job per media task. 256 MB handles tens of thousands of in-flight jobs.

Anti-ban sliding-window keys are bounded:

```
24h window × N sessions × ~3000 entries = N × 3000 sorted-set members
```

For 30 sessions that's ~90k entries — under 5 MB.

Persistence: `appendonly yes` + `appendfsync everysec`. The latency cost is negligible vs the data-loss cost.

## Network sizing

Outbound bandwidth: webhooks + the wppconnect ↔ WhatsApp tunnel.

Inbound bandwidth: incoming media bytes. A busy session with frequent video forwards can push 1-5 GB/day.

Egress to WhatsApp servers is roughly equal to inbound + outbound message throughput plus protocol overhead.

Always run WAPI in a region close to your typical recipient region — WhatsApp's edge is global but the nearer you are to users' phones, the better the QR scan and ack latency.

## When to add another deployment

Symptoms that mean "split":

- API host CPU pinned > 80% during normal hours after vertical scale.
- API host memory at OOM-kill risk.
- Postgres write latency > 50ms p95 sustained.
- Pairing new sessions becomes unreliable (timeouts, QR refresh stalls).
- You want isolation between tenants for compliance.

Don't split prematurely — one beefy host beats two stretched hosts in operational simplicity.

## Future scale paths (not in v2)

The single-API constraint is a v2 limitation, not a permanent one. Possible future improvements (none shipped):

- **Worker-per-session.** Each WhatsApp session in its own worker process; an API gateway routes by session id.
- **Sticky session router.** API tier becomes stateless; session ownership tracked in Redis with leader election.
- **Cluster-aware BullMQ.** Replace BullMQ with a queue that supports Redis Cluster sharding.
- **S3-backed media.** Removes the shared-volume requirement between API and worker.

Watch the changelog or [github.com/zakirkun/wapi](https://github.com/zakirkun/wapi) for movement on these.

## Where to next

- [Monitoring](monitoring.md) — what to watch as you grow.
- [Runbooks](runbooks.md) — Postgres slow / queue backed up.
- [Deployment](deployment.md) — production topology.

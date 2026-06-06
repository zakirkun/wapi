# Monitoring

Logs, metrics, and the signals that matter for keeping WAPI healthy in production.

WAPI does not bundle Prometheus or OpenTelemetry exporters in v2 — the focus is on **structured logs you can ingest** plus a few well-defined HTTP probes. If you need traces and metrics, scrape via your platform's existing log pipeline.

## Health probes

| Endpoint | Purpose | Auth |
|---|---|---|
| `GET /healthz` | Liveness — process is up. Returns `{"ok":true}` | none |
| `GET /readyz` | Readiness — checks Postgres and Redis. Returns 503 if either is down | none |

Use `/healthz` as the **liveness probe** for Kubernetes / your runtime — restart the container when it fails.

Use `/readyz` as the **readiness probe** — drop the pod from load balancer rotation when it fails. Don't restart on `/readyz` failures alone; transient DB/Redis blips would cause loops.

Probe interval: 10-30s. Failure threshold: 3. The internal cache TTL on these checks is 5s — they're cheap.

## Logs

WAPI logs to stdout via pino. Every line has these fields:

| Field | Type | Notes |
|---|---|---|
| `time` | ISO 8601 | UTC |
| `level` | `trace`/`debug`/`info`/`warn`/`error`/`fatal` | |
| `msg` | string | Human-readable summary |
| `requestId` | string | Matches `X-Request-Id` response header |
| `sessionId` | string | When the log relates to a specific session |
| `event` | string | When emitted by event bus or webhook dispatch |

Set `LOG_FORMAT=json` in production. Pipe stdout to your aggregator (Loki, CloudWatch, Datadog, ELK, ...). The fields above index well.

### Log levels in production

- `info` — production default. One line per request, one line per session state transition, one line per webhook delivery outcome.
- `warn` — anti-ban guard fires, queue depth alarms, retryable errors.
- `error` — request-handler exceptions, gateway failures, DB/Redis disconnects.
- `debug` — turn on temporarily during incidents. Adds wppconnect raw events, queue worker iterations, rate-limiter trace.
- `trace` — only useful for WAPI development. Don't ship.

### Useful log queries

```
level >= warn AND sessionId = "clxxx..."           # all warnings for one session
event = "session.banned"                           # critical
event = "media.processed" AND status = "FAILED"    # pipeline failures
msg ~ "rate limit hit"                             # 429 paths
status >= 500                                      # 5xx HTTP responses
```

## Operational signals

Even without metrics, the following queries on Postgres + Redis give you a real-time picture.

### Anti-ban

```sql
-- sessions paused right now
SELECT id, name, status, "pausedReason", "pausedUntil"
FROM "Session"
WHERE "pausedUntil" > now();
```

```sql
-- sessions tightening (I/O ratio guard)
SELECT id, name, meta->'ratioTight' as tight
FROM "Session"
WHERE meta->>'ratioTight' = 'true';
```

```bash
# live cap usage on a session
curl -s "$BASE/v1/sessions/$SID/limits" -H "Authorization: Bearer $KEY"
```

### Webhooks

```sql
-- DLQ size (dead deliveries)
SELECT "webhookId", count(*)
FROM "WebhookDelivery"
WHERE status = 'DEAD'
GROUP BY "webhookId"
ORDER BY count DESC;

-- average attempts to success last hour
SELECT avg(attempts)
FROM "WebhookDelivery"
WHERE status = 'OK' AND "createdAt" > now() - interval '1 hour';

-- slow receivers
SELECT "webhookId", avg("durationMs") as avg_ms, max("durationMs") as max_ms
FROM "WebhookDelivery"
WHERE status = 'OK' AND "createdAt" > now() - interval '15 minutes'
GROUP BY "webhookId"
ORDER BY avg_ms DESC;
```

### Campaigns

```sql
-- in-flight campaigns
SELECT id, name, status,
       (totals->>'pending')::int as pending,
       (totals->>'sent')::int    as sent,
       (totals->>'failed')::int  as failed
FROM "Campaign"
WHERE status IN ('SCHEDULED', 'RUNNING', 'PAUSED');
```

```sql
-- per-campaign failure breakdown
SELECT "campaignId", "errorCode", count(*)
FROM "CampaignTarget"
WHERE status = 'FAILED'
GROUP BY "campaignId", "errorCode"
ORDER BY count DESC;
```

### Queues (BullMQ via Redis)

```bash
# webhook queue depth
redis-cli LLEN bull:wapi-webhooks:wait
redis-cli LLEN bull:wapi-webhooks:delayed

# media queue depth
redis-cli LLEN bull:wapi-media:wait

# campaign queue depth
redis-cli LLEN bull:wapi-campaigns:wait
```

A built-in admin reader is available if you mount [bull-board](https://github.com/felixmosh/bull-board) — not bundled in WAPI.

### Sessions

```sql
SELECT status, count(*) FROM "Session" GROUP BY status;
```

You should normally see most rows in `CONNECTED`, a small handful in `RATE_LIMITED` after volume spikes. Persistent `BANNED` or `CONFLICT` is a signal to investigate.

### Disk

```bash
df -h /var/lib/wapi          # MEDIA_DIR + CHROMIUM_PROFILES_DIR mount
du -sh /var/lib/wapi/media   # media volume size
```

`MEDIA_DIR` grows linearly with inbound message volume. Plan for 30-90 days retention; rotate beyond that. See [Backup](backup.md) for the rotation script.

## Alerts to set up

The minimum viable alert list:

| Alert | Trigger | Severity | Action |
|---|---|---|---|
| `/healthz` failing | 3 consecutive failures | page | Restart |
| `/readyz` failing | 3 consecutive failures | page | Check DB / Redis |
| Any session in `BANNED` | event log `session.banned` | page | Run runbook: ban response |
| Webhook DLQ > 100 | SQL count of `status='DEAD'` | high | Investigate receiver health |
| `wapi-webhooks` queue wait > 1000 | Redis LLEN | high | Scale receiver or pause sender |
| `wapi-media` queue wait > 500 | Redis LLEN | medium | Scale media workers |
| Disk free on `MEDIA_DIR` < 20% | df check | high | Prune or grow |
| Postgres CPU > 80% sustained | DB metrics | medium | Index review |
| Sessions in `RATE_LIMITED` for > 30min | SQL on `pausedUntil` | medium | Tune anti-ban or wait |
| 5xx rate > 1% of req | log aggregator | high | Roll back or investigate |

The `session.banned`, `session.paused`, `session.throttled`, and `webhook.delivery.failed` events fire on the event bus too — you can subscribe via WebSocket from a monitoring side-car for sub-second alerting.

## Latency expectations

Rough numbers on a 4 vCPU host with 5 connected sessions:

| Operation | p50 | p95 |
|---|---|---|
| `POST /messages/text` (no anti-ban delay) | 80ms | 250ms |
| `POST /messages/text` (with mimicry typing) | 1500ms | 3500ms |
| `POST /messages/media` (5MB image, no transcode) | 600ms | 2000ms |
| `POST /messages/media?transcode=1` (video) | 5s | 15s |
| Inbound message → `message.received` webhook fired | 50ms | 200ms |
| Webhook delivery to receiver (excludes receiver latency) | 30ms | 100ms |

Outliers above p95 are usually anti-ban queue waits — that's by design. Don't optimize them away.

## Tracing

Each request gets an `X-Request-Id`. WAPI propagates it into every downstream log line, every webhook (`X-Wapi-Request-Id`), every WS frame (`reqId`). End-to-end correlation with no extra plumbing.

If you need OpenTelemetry, hook the `OTEL_EXPORTER_OTLP_ENDPOINT` env var (reserved in v2 but not consumed) — wire it via your own bootstrap before `import("./main.js")`. Future versions will accept it directly.

## Where to next

- [Runbooks](runbooks.md) — what to do when an alert fires.
- [Scaling](scaling.md) — when monitoring tells you to add capacity.
- [Webhook events](../reference/webhook-events.md) — events you can route to a monitoring side-car.

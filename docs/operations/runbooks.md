# Runbooks

Step-by-step playbooks for incidents. Each runbook starts with the alert that triggers it, the diagnosis steps, and the resolution.

## Session in `BANNED`

**Alert:** `session.banned` event fired, or `Session.status = 'BANNED'` in DB.

**What it means:** WhatsApp flagged the number. Sends are blocked for 1 year by anti-ban guard. The session is dead.

**Diagnosis:**

```sql
SELECT id, name, status, "pausedReason", "pausedUntil", meta
FROM "Session"
WHERE status = 'BANNED';
```

Check `meta` for `lastSeenAt` and the gateway error message. Look at the last 24h of outbound activity:

```sql
SELECT type, count(*), min("createdAt"), max("createdAt")
FROM "Message"
WHERE "sessionId" = '<id>' AND direction = 'OUT'
  AND "createdAt" > now() - interval '24 hours'
GROUP BY type;
```

**Resolution:**

1. Notify owner — the number is gone. WhatsApp does not unban.
2. `DELETE /v1/sessions/:id` to clean up.
3. Provision a new number. Wait at least 24 hours after registration before pairing.
4. Create a fresh session, pair the new number.
5. **Investigate why.** Common causes:
   - Identical message to many recipients (templates without variables).
   - Volume spike beyond warmup curve.
   - Recipient reports.
   - Brand-new number (no warmup history).
6. Tighten anti-ban for similar sessions: lower `minuteCap`, raise `recipientCooldownSec`, ensure templates use variables.

## Session stuck in `CONFLICT`

**Alert:** `session.banned` event with `reason: "CONFLICT"`.

**What it means:** Another device claimed the WhatsApp Web slot. WAPI lost the session.

**Diagnosis:** Check the phone's Linked Devices list (Settings → Linked Devices). Look for unfamiliar entries.

**Resolution:**

1. On the phone, log out **every** linked device.
2. `POST /v1/sessions/:id/resume` to clear the 1y pause:
   ```bash
   curl -s -X POST "$BASE/v1/sessions/$SID/resume" -H "Authorization: Bearer $KEY"
   ```
3. `POST /v1/sessions/:id/start` to re-pair.
4. Scan QR.
5. Set up an alert on `session.banned` with `reason: "CONFLICT"` so this doesn't slip past you.

If conflicts repeat: someone has access to the phone or the session token leaked. Rotate `MASTER_API_KEY`, audit who's holding session keys, lock down phone access.

## Session paused — `burst_fail`

**Alert:** `session.paused` event with `reason: "burst_fail"`.

**What it means:** 5 send failures in 60 seconds. Anti-ban guard set `pausedUntil = now + 5min`.

**Diagnosis:**

```sql
SELECT "errorCode", count(*)
FROM "Message"
WHERE "sessionId" = '<id>' AND status = 'FAILED'
  AND "updatedAt" > now() - interval '5 minutes'
GROUP BY "errorCode"
ORDER BY count DESC;
```

Common patterns:

- Many `INVALID_RECIPIENT` → bad phone numbers in your list. Clean source.
- Many `GATEWAY_TIMEOUT` → wppconnect / WhatsApp Web hiccup. Wait it out.
- Many `RATE_LIMITED` → caps too tight or campaign too aggressive.

**Resolution:**

1. Wait 5 minutes — pause clears automatically.
2. If you can't wait: investigate root cause first. If safe (e.g. transient gateway timeouts), `POST /sessions/:id/resume`.
3. If recurring: tune. Options:
   - Lower campaign concurrency (it already runs at session pace, but reduce list size).
   - Raise `recipientCooldownSec` to spread retries.
   - Validate JIDs upstream before adding to campaigns.

## Webhook DLQ growing

**Alert:** `webhook.delivery.failed` events firing, or DLQ size SQL > 100.

**Diagnosis:**

```sql
SELECT "lastError"->>'code' as err, count(*)
FROM "WebhookDelivery"
WHERE status = 'DEAD'
  AND "updatedAt" > now() - interval '1 hour'
GROUP BY err
ORDER BY count DESC;
```

| Error code | Usual cause |
|---|---|
| `HTTP_5xx` | Receiver crashed or overloaded |
| `HTTP_4xx` (besides 408/429) | Receiver rejected payload — schema mismatch or auth |
| `TIMEOUT` | Receiver too slow (> `WEBHOOK_TIMEOUT_MS`) |
| `TLS_ERROR` | Cert expired or untrusted |
| `CONNECT_REFUSED` | Receiver unreachable |

**Resolution:**

1. **Receiver outage:** wait until receiver is healthy.
2. **Schema mismatch:** roll back receiver, then redeliver:
   ```bash
   curl -s -X POST "$BASE/v1/webhooks/$WHID/redeliver-dead" \
     -H "Authorization: Bearer $KEY"
   ```
3. **Persistent slowness:** scale receiver horizontally or split webhook configs (one config per event class so a slow handler doesn't block others).
4. **Wrong URL:** `PATCH /webhooks/:id` to fix, then redeliver dead.

After bulk redeliver, watch `WebhookDelivery` for the next 30 minutes. If DLQ grows again, pause the webhook (`PATCH` with `enabled: false`) until receiver is verified.

## Campaign stuck in `RUNNING`

**Alert:** `Campaign.status = 'RUNNING'` for > expected duration, or `pending` count flat.

**Diagnosis:**

```sql
SELECT id, name, status, totals, "updatedAt"
FROM "Campaign"
WHERE id = '<id>';

SELECT status, count(*) FROM "CampaignTarget"
WHERE "campaignId" = '<id>' GROUP BY status;
```

```bash
# is the queue actually working?
redis-cli LLEN bull:wapi-campaigns:wait
redis-cli LLEN bull:wapi-campaigns:active
redis-cli LLEN bull:wapi-campaigns:failed
```

**Likely causes:**

- Session is `RATE_LIMITED` or `BANNED` — every target hits the pause guard and accumulates failures.
- BullMQ job state lost (Redis crashed without persistence).
- Worker process dead.

**Resolution:**

1. If session paused: resolve the pause first (run the session runbook).
2. If queue empty but targets `PENDING`: re-enqueue with `POST /campaigns/:id/resume`.
3. If worker dead: restart the API container — campaign worker runs in-process.
4. If BullMQ failed jobs growing: inspect via bull-board if mounted, or:
   ```bash
   redis-cli LRANGE bull:wapi-campaigns:failed 0 10
   ```

## Media worker not draining

**Alert:** `wapi-media` queue wait > 500, or inbound thumbnails/transcoded URLs returning 404 longer than expected.

**Diagnosis:**

```bash
redis-cli LLEN bull:wapi-media:wait
redis-cli LLEN bull:wapi-media:active
docker compose logs --tail=200 wapi-media-worker
```

**Likely causes:**

- ffmpeg missing or wrong version.
- Disk full on `MEDIA_DIR`.
- Worker crashed and didn't restart.
- Concurrency too low for current load.

**Resolution:**

1. Confirm `ffmpeg -version` works in the worker container/process.
2. Check disk: `df -h /data/media`.
3. Logs for `DISK_LOW` or `MEDIA_PIPELINE_TIMEOUT` errors.
4. Scale concurrency: bump `MEDIA_WORKER_CONCURRENCY` (each unit ≈ 1 vCPU).
5. Scale replicas: add another worker container.
6. If a specific job hangs: `MediaJob` is recorded in DB; query for `status = 'RUNNING' AND "startedAt" < now() - interval '5 minutes'` and mark them `FAILED` to free workers.

## Postgres slow / timing out

**Alert:** request p95 spikes, `DB_ERROR` codes in logs.

**Diagnosis:**

```sql
-- top slow queries
SELECT query, calls, mean_exec_time, max_exec_time
FROM pg_stat_statements
ORDER BY mean_exec_time DESC LIMIT 20;

-- table sizes
SELECT relname, n_live_tup, pg_size_pretty(pg_total_relation_size(relid))
FROM pg_stat_user_tables
ORDER BY n_live_tup DESC LIMIT 10;
```

**Likely causes:**

- `Message` table grew past 50M rows — unindexed `chatId` queries scan.
- `WebhookDelivery` not pruned — DLQ history accumulates.
- Long transactions blocking writers.

**Resolution:**

1. Confirm indexes exist on `Message(sessionId, chatId, createdAt)`, `WebhookDelivery(status, updatedAt)`, `CampaignTarget(campaignId, status)`.
2. Set up a nightly prune for `Message`/`MessageEdit` older than retention (see [Backup](backup.md)).
3. Vacuum: `VACUUM ANALYZE "Message";` if autovacuum is behind.
4. If autovacuum is starving: tune `autovacuum_vacuum_cost_limit` upward.

## Redis lost data after restart

**Alert:** campaigns dropped to `PENDING` after Redis restart, webhook deliveries replaying old jobs.

**Cause:** AOF persistence wasn't enabled, Redis flushed in-memory state on restart.

**Resolution:**

1. Enable AOF: `redis-server --appendonly yes` (or in your Redis config).
2. Migrate from `appendfsync no` to `appendfsync everysec` (default).
3. For the existing data: `POST /campaigns/:id/resume` to re-enqueue PENDING targets.
4. Webhook DLQ rows in Postgres are unaffected; replay from DB:
   ```bash
   curl -s -X POST "$BASE/v1/webhooks/$WHID/redeliver-dead" \
     -H "Authorization: Bearer $KEY"
   ```

## High `RATE_LIMITED` rate from clients

**Alert:** spike in 429 responses, especially `bucket: minute`.

**Diagnosis:**

```bash
curl -s "$BASE/v1/sessions/$SID/limits" -H "Authorization: Bearer $KEY"
```

Look at `usage.minute` vs `effectiveMinuteCap`.

**Resolution:**

- **Caps too low:** raise via `PATCH /v1/sessions/:id/limits`. Stay below WhatsApp-safe levels (see [Anti-ban guide](../guides/anti-ban.md)).
- **Bursty client:** push client to use `Idempotency-Key` and respect `retryAfterMs`.
- **Warmup still capping:** check `warmup.day` — sessions on day 1-3 cap at 20-80/day regardless of `dailyCap`.

## Sessions all show `DISCONNECTED` after restart

**Alert:** post-deploy, every session shows `DISCONNECTED`.

**Cause:** `CHROMIUM_PROFILES_DIR` not persisted across restart, or token blob columns wiped.

**Resolution:**

1. Verify volume mount: `ls $CHROMIUM_PROFILES_DIR/<sessionId>/` should show Chromium profile files.
2. If profiles are intact: `POST /v1/sessions/:id/start` for each — wppconnect resumes from `Session.tokenBlob`.
3. If `Session.tokenBlob IS NULL` for many: re-pair (scan QR). Only happens if DB was restored without the column or if data loss occurred.

Always mount `CHROMIUM_PROFILES_DIR` and `MEDIA_DIR` on durable storage. Ephemeral volumes cause this.

## All HTTP requests return 503 `DEPENDENCY_DOWN`

**Cause:** Postgres or Redis unreachable.

**Diagnosis:**

```bash
curl -s "$BASE/readyz" -i
# look for "deps": { "postgres": false, "redis": false }
```

**Resolution:**

1. Restore the failing dependency.
2. WAPI auto-reconnects within seconds — no API restart needed.
3. If not recovering, check connection limits (`max_connections` on Postgres, Redis maxclients).

## Where to next

- [Monitoring](monitoring.md) — set up the alerts referenced here.
- [Scaling](scaling.md) — long-term capacity decisions.
- [Anti-ban guide](../guides/anti-ban.md) — for tuning context.

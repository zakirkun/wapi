# Backup & restore

WAPI's durable state lives in three places: Postgres, the media filesystem, and the Chromium profiles directory. This page covers what to back up, how often, and how to restore.

## What to back up

| Source | Holds | Backup priority | Restore impact if lost |
|---|---|---|---|
| **Postgres** | Sessions (incl. token blobs), messages, chats, webhooks, campaigns, opt-outs | Critical | Re-pair every session; lose all history |
| **`MEDIA_DIR`** | Inbound + outbound media bytes | High | Signed URLs return 404; messages still queryable |
| **`CHROMIUM_PROFILES_DIR`** | Per-session Chromium profile | Medium | Sessions restart but may need a fresh QR if token is also stale |
| **`.env`** | Master API key, signing key, DB/Redis URLs | Critical | Loss of `MASTER_API_KEY` means rotating per-session keys; loss of `MEDIA_SIGNING_KEY` invalidates all signed URLs |
| **Redis** | In-flight queue jobs, anti-ban counters | Low | Pending campaigns drop to PENDING (resume), DLQ replay still works from Postgres |

The first three plus `.env` are what you actually back up. Redis is acceptable to lose.

## Backup strategy

A reasonable baseline:

| What | Frequency | Tool |
|---|---|---|
| Postgres logical dump (`pg_dump`) | Daily | `pg_dump --format=custom` |
| Postgres WAL archive | Continuous | `archive_command` to S3/GCS |
| `MEDIA_DIR` snapshot | Daily | `rsync` / volume snapshot |
| `CHROMIUM_PROFILES_DIR` snapshot | Daily | `rsync` / volume snapshot |
| `.env` (encrypted) | Once + on rotation | secrets manager |
| Retention | 30 days for daily dumps, 7 days for WAL | |

WAL + base backup gives point-in-time recovery. Logical dumps give portability across Postgres versions.

## Postgres backup

### Logical dump (portable)

```bash
PGPASSWORD=$WAPI_DB_PASS pg_dump \
  --host=$WAPI_DB_HOST --port=5432 \
  --username=wapi --dbname=wapi \
  --format=custom --compress=9 \
  --file="/backups/wapi-$(date +%Y%m%d-%H%M).pgdump"
```

Run via cron from a backup host that has `pg_dump 16+`. Targets: S3, GCS, an off-host directory — anywhere not on the same disk as the live DB.

### Physical / WAL archive (point-in-time)

In `postgresql.conf`:

```
wal_level = replica
archive_mode = on
archive_command = 'aws s3 cp %p s3://wapi-wal/%f'
```

Take a base backup once a week with `pg_basebackup`. Combine the base backup with the WAL stream to roll forward to any second.

### Verifying

A backup you haven't restored is a backup you don't have. Once a month:

```bash
createdb wapi_restore_test
pg_restore --dbname=wapi_restore_test /backups/wapi-latest.pgdump
psql -d wapi_restore_test -c "SELECT count(*) FROM \"Message\""
dropdb wapi_restore_test
```

Compare counts against the live DB. Anomalies → investigate the backup chain before you need it.

## Media filesystem backup

`MEDIA_DIR` is append-mostly: WAPI writes new files, never edits, deletes only on session deletion. `rsync` on the live tree is safe.

```bash
rsync -a --delete --link-dest=/backups/media/yesterday \
  /var/lib/wapi/media/ /backups/media/today/
mv /backups/media/yesterday /backups/media/two-days-ago
mv /backups/media/today /backups/media/yesterday
```

`--link-dest` deduplicates between snapshots — only changed files cost disk.

For large deployments, a volume-level snapshot (EBS / GCP PD / ZFS) is cheaper.

### Pruning old media

Production deployments need a retention policy or `MEDIA_DIR` grows forever. A simple monthly prune:

```bash
# delete media files referenced by messages older than 90 days
psql $DATABASE_URL <<'SQL'
SELECT "mediaUrl"
FROM "Message"
WHERE "createdAt" < now() - interval '90 days'
  AND "mediaUrl" IS NOT NULL;
SQL
# pipe to a script that deletes the FsMediaStore ref + nulls the column
```

Or simpler: rotate by mtime on disk and rely on signed-URL 404 for stale references:

```bash
find /var/lib/wapi/media -type f -mtime +90 -delete
```

Document your retention in the [legal disclosure](../reference/legal.md) so recipients know how long their media stays.

## Chromium profiles backup

`CHROMIUM_PROFILES_DIR` is per-session state that lets restarts skip QR pairing. Treat it like media — `rsync` daily.

If you lose this directory but Postgres `Session.tokenBlob` is intact, WAPI re-creates the profile on next `start` from the token. You'll skip QR if the token is still valid; if not, you'll need to re-pair.

## `.env` backup

Encrypt and store in a secrets manager (Vault, 1Password, AWS Secrets Manager). The two values that matter most:

| Var | Why critical |
|---|---|
| `MASTER_API_KEY` | All admin operations |
| `MEDIA_SIGNING_KEY` | Signed media URLs become invalid if rotated |

Rotate `MASTER_API_KEY` carefully — there's no rotation endpoint. Update the env, restart the API, and update every client that uses it.

`MEDIA_SIGNING_KEY` rotation invalidates **every** outstanding signed URL. Plan for it: rotate during a maintenance window after media URL TTLs expire, or build a fallback that resigns on demand.

## Restore procedures

### Full DB restore

```bash
# stop WAPI
sudo systemctl stop wapi.service wapi-media.service

# restore Postgres
dropdb wapi
createdb wapi -O wapi
pg_restore --dbname=wapi /backups/wapi-latest.pgdump

# restore media + chromium profiles
rsync -a /backups/media/today/ /var/lib/wapi/media/
rsync -a /backups/chromium/today/ /var/lib/wapi/chromium-profiles/

# restart
sudo systemctl start wapi.service wapi-media.service
```

Sessions whose tokens were captured in the dump come back online without QR. Sessions that paired between the dump and the restore window need re-pairing.

### Single-session restore

You usually want this less than you think. WAPI doesn't ship a per-session export tool. The closest is:

```sql
COPY (SELECT * FROM "Session" WHERE id = '<id>') TO '/tmp/session.csv';
COPY (SELECT * FROM "Message" WHERE "sessionId" = '<id>') TO '/tmp/messages.csv';
-- repeat for chats, contacts, webhooks, campaigns, ...
```

Then load on the target. Tedious; consider whether session-level restore is what you actually need vs deployment-wide rollback.

### After a Redis outage

If Redis was wiped:

1. Webhook DLQ rows in Postgres are intact. Replay:
   ```bash
   curl -s -X POST "$BASE/v1/webhooks/$WHID/redeliver-dead" \
     -H "Authorization: Bearer $KEY"
   ```
2. Pending campaigns: `POST /v1/campaigns/:id/resume` re-enqueues PENDING targets.
3. Anti-ban counters: empty. Sessions briefly send at full caps until the windows fill again — for fresh deployments this is negligible; for active fleets, monitor for spikes the first few minutes.

### Lost `MEDIA_SIGNING_KEY`

If you lose the signing key:

1. Restore from `.env` backup if you have one.
2. Otherwise, generate a new one. Every previously-issued signed URL is now invalid — clients will get 403/410.
3. Notify webhook receivers: media URLs in past `message.received` payloads no longer resolve.
4. New messages onward sign with the new key normally.

The signing key is the single highest-impact secret to back up.

## Disaster recovery drill

Once a quarter:

1. Spin up a parallel host.
2. Restore the latest backup.
3. Pair one test session.
4. Send a text both ways, scan a QR, verify the WS event arrives.
5. Tear down.

Total cost: ~30 min. Catches every silent backup-pipeline regression before they bite.

## What WAPI doesn't back up for you

WAPI ships no built-in backup tooling — there's no `POST /v1/admin/backup`. The reasoning:

- Postgres + filesystem already have mature backup ecosystems.
- Backup tooling owned by the platform (your hoster, IT) is more reliable than tooling shipped by an app.
- Building backup into the app surface invites half-measures.

Use your existing infrastructure. The list above tells you what to point it at.

## Where to next

- [Deployment](deployment.md) — volume layout that makes backup easy.
- [Runbooks / Postgres slow](runbooks.md#postgres-slow--timing-out) — when restore meets performance.
- [Legal](../reference/legal.md) — retention disclosure obligations.

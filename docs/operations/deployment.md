# Deployment

How to run WAPI in production. The build artifact is the same regardless of where it lands — Docker, bare metal, or a container scheduler.

## Topology

The smallest production deployment looks like this:

```mermaid
flowchart LR
  LB[Load balancer / TLS]
  API[WAPI api container]
  MED[WAPI media worker × N]
  PG[(Postgres)]
  RD[(Redis)]
  FS[(Persistent volume<br>media + chromium-profiles)]

  LB --> API
  API <--> PG
  API <--> RD
  MED <--> PG
  MED <--> RD
  API <--> FS
  MED <--> FS
```

- **One API container** owns all sessions. The Chromium instances live inside it.
- **N media workers** drain the `wapi-media` queue. Stateless; scale on CPU.
- **Postgres** is the only durable store for messages, sessions, and metadata.
- **Redis** is the queue + anti-ban counters store. Persistence (AOF) recommended.
- **Persistent volume** mounted at `MEDIA_DIR` and `CHROMIUM_PROFILES_DIR` and shared between API and media workers.

> **You cannot horizontally scale the API tier in v2.** A second API process would launch its own Chromium for the same session — both would conflict and one would land in `CONFLICT`. Stick to one API container per WAPI deployment. Scale up vertically; split tenants across separate WAPI deployments.

## Sizing

Per session at idle: ~250-400 MB RAM (Chromium), low CPU. Per session at active sending: ~500 MB RAM, ~0.2-0.5 vCPU.

| Sessions | Suggested API host | Notes |
|---|---|---|
| 1-3 | 2 vCPU, 4 GB | dev / single-tenant SMB |
| 4-10 | 4 vCPU, 8 GB | small fleet |
| 11-20 | 8 vCPU, 16 GB | upper bound on a single host |
| > 20 | split across multiple WAPI deployments | one process can't safely own this many Chromium instances |

Media workers: 1 vCPU per concurrent ffmpeg job. Start with 2-4 workers at concurrency 2 each. Scale on `wapi-media` queue depth.

Postgres: `db.t3.medium` (or equivalent) handles a 20-session deployment. The hot tables are `Message`, `WebhookDelivery`, `CampaignTarget`. Add IOPS for high-volume campaigns.

Redis: small. 256 MB usually sufficient. Persistence: AOF every second.

## Docker Compose (single host)

The simplest production-grade setup. Suitable for a VPS or a single beefy box.

```yaml
# docker-compose.yml — production overlay
services:
  postgres:
    image: postgres:16-alpine
    restart: always
    environment:
      POSTGRES_USER: wapi
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: wapi
    volumes:
      - pg-data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U wapi"]
      interval: 10s

  redis:
    image: redis:7-alpine
    restart: always
    command: ["redis-server", "--appendonly", "yes"]
    volumes:
      - redis-data:/data

  wapi:
    build: .
    restart: always
    depends_on:
      postgres: { condition: service_healthy }
      redis:    { condition: service_started }
    environment:
      NODE_ENV: production
      WORKER_ROLE: api
      LOG_FORMAT: json
      DATABASE_URL: postgresql://wapi:${POSTGRES_PASSWORD}@postgres:5432/wapi
      REDIS_URL:    redis://redis:6379
      MASTER_API_KEY:    ${MASTER_API_KEY}
      MEDIA_SIGNING_KEY: ${MEDIA_SIGNING_KEY}
      MEDIA_DIR:               /data/media
      CHROMIUM_PROFILES_DIR:   /data/chromium-profiles
      SHUTDOWN_GRACE_MS:       45000
    volumes:
      - wapi-data:/data
    ports:
      - "127.0.0.1:3000:3000"     # behind a TLS proxy
    healthcheck:
      test: ["CMD-SHELL", "curl -fsS http://localhost:3000/healthz || exit 1"]
      interval: 30s

  wapi-media-worker:
    build: .
    restart: always
    depends_on:
      postgres: { condition: service_healthy }
      redis:    { condition: service_started }
    environment:
      NODE_ENV: production
      WORKER_ROLE: media
      LOG_FORMAT: json
      DATABASE_URL: postgresql://wapi:${POSTGRES_PASSWORD}@postgres:5432/wapi
      REDIS_URL:    redis://redis:6379
      MEDIA_SIGNING_KEY: ${MEDIA_SIGNING_KEY}
      MEDIA_DIR:    /data/media
      MEDIA_WORKER_CONCURRENCY: "4"
    volumes:
      - wapi-data:/data           # SAME volume as wapi
    deploy:
      replicas: 2

volumes:
  pg-data:
  redis-data:
  wapi-data:
```

`wapi-data` is shared between api and media workers — that's how the worker reaches inbound media bytes. Mount it on durable storage (EBS, persistent disk, ZFS).

Front this with nginx, Caddy, or Traefik for TLS. Example nginx:

```nginx
server {
  listen 443 ssl http2;
  server_name wapi.example.com;
  ssl_certificate     /etc/letsencrypt/live/wapi.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/wapi.example.com/privkey.pem;

  client_max_body_size 50m;     # keep this >= MEDIA_MAX_BYTES * 4/3 for base64

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;     # WS upgrade
    proxy_set_header Connection $connection_upgrade;
    proxy_read_timeout 120s;
  }
}

map $http_upgrade $connection_upgrade {
  default upgrade;
  ''      close;
}
```

The `Connection: $connection_upgrade` map is required for the `/v1/sessions/:id/ws` upgrade.

## Bare metal (systemd)

For VPS / on-prem without Docker. The runner script is at `scripts/run-bare.sh`; the unit files are at `scripts/wapi.service` and `scripts/wapi-media.service`.

```bash
# install location
sudo useradd -r -s /usr/sbin/nologin wapi
sudo mkdir -p /opt/wapi /var/lib/wapi/media /var/lib/wapi/chromium
sudo chown -R wapi:wapi /opt/wapi /var/lib/wapi
sudo rsync -a --delete ./ /opt/wapi/

# environment
sudo install -m 600 -o wapi -g wapi .env /etc/wapi.env

# install systemd units
sudo install -m 644 scripts/wapi.service       /etc/systemd/system/wapi.service
sudo install -m 644 scripts/wapi-media.service /etc/systemd/system/wapi-media.service
sudo systemctl daemon-reload

# build + migrate
sudo -u wapi bash -c "cd /opt/wapi && ./scripts/run-bare.sh install"
sudo -u wapi bash -c "cd /opt/wapi && ./scripts/run-bare.sh migrate"

# enable + start
sudo systemctl enable --now wapi.service wapi-media.service

# tail logs
sudo journalctl -u wapi -f
sudo journalctl -u wapi-media -f
```

Edit the unit files to point `WorkingDirectory`, `EnvironmentFile`, and `ExecStartPre` at your install path if you deploy elsewhere than `/opt/wapi`.

The unit files set:

- `Restart=on-failure` with `RestartSec=5s`.
- `LimitNOFILE=65536` (Chromium opens many fds).
- `MemoryHigh=8G` / `MemoryMax=12G` (tune to host).
- `User=wapi`, `Group=wapi`.

## Database

```sql
CREATE USER wapi WITH PASSWORD '...';
CREATE DATABASE wapi OWNER wapi;
\c wapi
GRANT ALL ON SCHEMA public TO wapi;
```

Run migrations on every deploy:

```bash
DATABASE_URL=... pnpm --filter @wapi/server prisma migrate deploy
```

The Docker entrypoint does this automatically when the container starts as `WORKER_ROLE=api|all`.

Backup strategy: `pg_dump` daily + WAL archival. See [backup](backup.md).

## Redis

`redis-server --appendonly yes` is the minimum. Persistence matters because:

- Webhook deliveries in flight live in BullMQ (Redis-backed).
- Anti-ban sliding-window counters live in Redis.
- Campaign job state lives in Redis.

A Redis crash without persistence = lost in-flight deliveries (DLQ replay still works because `WebhookDelivery` rows are in Postgres, but campaigns drop to PENDING and need a `resume`).

If you operate Redis Cluster, use a single shard for WAPI — BullMQ doesn't support cluster sharding cleanly.

## TLS

Always terminate TLS at the proxy. WAPI has no built-in TLS handler. Outbound webhooks should target HTTPS receivers — WAPI sends to plain HTTP if asked but warns in logs.

For WS, ensure your proxy supports the `Upgrade` header (most do).

## Logging

WAPI logs to stdout via pino. Format:

- `LOG_FORMAT=json` in production — one JSON line per event.
- `LOG_FORMAT=pretty` in dev — colorised.

Stream the json output to your log aggregator (Loki, CloudWatch, Datadog, etc.). The `requestId` field correlates with the `X-Request-Id` header on every response — surface it in your dashboards.

## Resources & limits

Container resource hints:

```yaml
api:
  resources:
    limits:    { memory: 12G, cpus: "4" }
    requests:  { memory:  4G, cpus: "1" }

media-worker:
  resources:
    limits:    { memory:  4G, cpus: "2" }
    requests:  { memory:  1G, cpus: "0.5" }
```

Postgres: 2 vCPU / 4 GB minimum. Redis: 256 MB / 0.25 vCPU. Both scale up with session count and message volume.

## Where to next

- [Monitoring](monitoring.md) — what to scrape and what to alert on.
- [Runbooks](runbooks.md) — incident playbooks.
- [Scaling](scaling.md) — sizing and split strategies.
- [Backup](backup.md) — data durability.

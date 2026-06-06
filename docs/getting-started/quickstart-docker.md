# Quickstart — Docker

Goal: a paired WhatsApp number sending and receiving messages through WAPI in five minutes.

## Prerequisites

- Docker 24+ with Compose v2.
- A WhatsApp account (phone number) you control. Use a fresh number for testing.
- 2+ GB free RAM (Chromium per session is heavy).

## 1. Configure secrets

```bash
git clone https://github.com/zakirkun/wapi.git
cd wapi
cp .env.example .env
```

Edit `.env` and set at least these two values:

```bash
MASTER_API_KEY=$(openssl rand -hex 24)
MEDIA_SIGNING_KEY=$(openssl rand -hex 24)
```

Both must be at least 8 chars. Save them somewhere safe — clients will need `MASTER_API_KEY` to create sessions.

## 2. Start the stack

```bash
docker compose up -d --build
```

This spins up four containers:

| Service | Image | Purpose |
|---|---|---|
| `postgres` | `postgres:16-alpine` | Session and message store |
| `redis` | `redis:7-alpine` | BullMQ queues + anti-ban counters |
| `wapi` | local build | API server, port 3000 |
| `wapi-media-worker` | local build, `WORKER_ROLE=media` | Media transcode worker |

Migrations run automatically on first start.

Confirm everything is healthy:

```bash
docker compose ps
curl -s http://localhost:3000/healthz
# {"ok":true}
```

If `wapi` is unhealthy, check logs:

```bash
docker compose logs -f wapi
```

## 3. Create a session

```bash
curl -s -X POST http://localhost:3000/v1/sessions \
  -H "Authorization: Bearer $MASTER_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"demo"}' | tee session.json
```

Response:

```json
{
  "id": "clxxx...",
  "name": "demo",
  "apiKey": "wapi_..."
}
```

Save `apiKey` — that is the per-session bearer.

```bash
SESSION_ID=$(jq -r .id  < session.json)
SESSION_KEY=$(jq -r .apiKey < session.json)
```

## 4. Start the session

```bash
curl -s -X POST "http://localhost:3000/v1/sessions/$SESSION_ID/start" \
  -H "Authorization: Bearer $SESSION_KEY"
```

WAPI launches Chromium and asks WhatsApp Web for a QR code. Status moves to `PAIRING` within a few seconds.

## 5. Pair the device

```bash
curl -s "http://localhost:3000/v1/sessions/$SESSION_ID/qr" \
  -H "Authorization: Bearer $SESSION_KEY" -o qr.png
```

Open `qr.png` and scan it from WhatsApp on your phone (Settings → Linked Devices → Link a Device). The status moves to `CONNECTED`.

If you need to refresh the QR (it rotates), just re-run the curl.

## 6. Send a message

```bash
curl -s -X POST http://localhost:3000/v1/messages/text \
  -H "Authorization: Bearer $SESSION_KEY" \
  -H "Content-Type: application/json" \
  -d '{"to":"5511999999999@c.us","body":"hello from WAPI"}'
```

You will see the message arrive on the recipient's phone.

## 7. Receive realtime events

Register a webhook (replace the URL with your test endpoint, e.g. https://webhook.site):

```bash
curl -s -X POST http://localhost:3000/v1/webhooks \
  -H "Authorization: Bearer $SESSION_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "url":"https://webhook.site/<your-id>",
    "events":["message.received","message.ack"]
  }'
```

Send a message *to* your paired number from another phone. Within seconds the webhook fires with a `message.received` payload (see [`guides/webhooks.md`](../guides/webhooks.md) for signature verification).

Or stream events live via WebSocket (Node example):

```bash
node examples/curl/07-ws-listen.mjs
```

## 8. Open the API docs

Swagger UI: <http://localhost:3000/docs>
OpenAPI JSON: <http://localhost:3000/openapi.json>

Both update as routes register on boot.

## Next steps

- Persist your message history queries: [Messaging guide](../guides/messaging.md).
- Configure rate caps and warmup: [Anti-ban guide](../guides/anti-ban.md).
- Run a campaign: [Campaigns guide](../guides/campaigns.md).
- Move from compose to a real production deploy: [Operations](../operations/deployment.md).

## Cleanup

```bash
docker compose down -v   # ⚠ deletes data volumes too
```

Keep volumes between restarts? Drop the `-v` flag.

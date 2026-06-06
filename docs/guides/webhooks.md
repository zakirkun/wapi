# Webhooks

Outbound webhooks deliver session events to a URL you control. Each delivery is signed, retried on failure, and persisted in `WebhookDelivery` for replay.

## Register

```bash
curl -s -X POST http://localhost:3000/v1/webhooks \
  -H "Authorization: Bearer $KEY" \
  -d '{
    "url":"https://your-app.example.com/wapi",
    "secret":"whsec_pick_a_strong_value",
    "events":["message.received","message.ack","session.status"]
  }'
```

`secret` is optional — if you omit it, WAPI generates one and returns it once. Store it; you cannot fetch it again.

`events` is the filter. Use `["*"]` to receive everything. Update the filter with `PATCH /v1/webhooks/:id`.

A session may have multiple webhooks; each receives a copy of every matching event.

## Headers on every delivery

| Header | Value |
|---|---|
| `X-Wapi-Event` | Event name (e.g. `message.received`) |
| `X-Wapi-Timestamp` | Unix seconds, used for signature |
| `X-Wapi-Signature` | `sha256=<hex>` HMAC over `<ts>.<rawBody>` |
| `X-Wapi-Delivery` | UUID — idempotency key |
| `X-Wapi-Session` | Session id |
| `Content-Type` | `application/json` |
| `User-Agent` | `wapi-webhook/<version>` |

## Verify the signature

The signature scheme is the HMAC of `<timestamp>.<raw-body>` (concat with a literal `.`) keyed by your secret.

Node:

```ts
import crypto from "node:crypto";

function verify(req: Request, secret: string) {
  const sig = req.headers["x-wapi-signature"]?.toString() ?? "";
  const ts  = req.headers["x-wapi-timestamp"]?.toString() ?? "";
  if (!sig.startsWith("sha256=")) return false;

  // reject if more than 5 min old (replay window)
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${ts}.${req.rawBody}`)
    .digest("hex");

  return crypto.timingSafeEqual(
    Buffer.from(sig.slice(7), "hex"),
    Buffer.from(expected, "hex"),
  );
}
```

Python:

```python
import hmac, hashlib, time

def verify(headers, raw_body: bytes, secret: str) -> bool:
    sig = headers.get("x-wapi-signature", "")
    ts  = headers.get("x-wapi-timestamp", "")
    if not sig.startswith("sha256="):
        return False
    if abs(time.time() - int(ts)) > 300:
        return False
    expected = hmac.new(
        secret.encode(),
        f"{ts}.".encode() + raw_body,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(sig[7:], expected)
```

You **must** sign over the raw body bytes — re-serialising JSON breaks the signature. In Express use `express.raw({ type: "application/json" })` for the webhook route only.

## Idempotency

`X-Wapi-Delivery` is unique per attempt. WAPI may retry the same delivery up to 6 times — your handler must dedupe on this id. Suggested table:

```sql
CREATE TABLE wapi_deliveries(
  id TEXT PRIMARY KEY,
  received_at TIMESTAMPTZ DEFAULT now()
);
```

Insert and ignore conflicts. Skip processing on conflict.

## Retry curve

WAPI uses BullMQ with exponential backoff. Schedule:

```
attempt 1   immediate
attempt 2   +1m
attempt 3   +5m
attempt 4   +30m
attempt 5   +2h
attempt 6   +12h
attempt 7   +24h  (final)
```

A delivery is considered successful on any 2xx response within 10 seconds. 4xx (other than 408/429) marks the delivery `DEAD` immediately — no retry — so you can fail fast on schema-incompatible events.

## Dead letter

When all retries fail, the row in `WebhookDelivery` moves to `status='DEAD'`. Inspect:

```bash
curl -s "$BASE/v1/webhooks/$WHID/deliveries?status=DEAD&limit=20" \
  -H "Authorization: Bearer $KEY"
```

Replay one or all dead deliveries:

```bash
curl -s -X POST "$BASE/v1/webhooks/$WHID/deliveries/$DELID/redeliver" \
  -H "Authorization: Bearer $KEY"

curl -s -X POST "$BASE/v1/webhooks/$WHID/redeliver-dead" \
  -H "Authorization: Bearer $KEY"
```

## Event catalog (highlights)

| Event | Fires when |
|---|---|
| `session.status` | DISCONNECTED ↔ PAIRING ↔ OPENING ↔ CONNECTED ↔ CONFLICT/BANNED |
| `session.qr` | QR refreshes during pairing |
| `session.banned` | Anti-ban detected CONFLICT/BANNED — session paused |
| `message.received` | Inbound message |
| `message.ack` | Outbound message status moves (SENT/DELIVERED/READ/PLAYED) |
| `message.edited` | Counterparty edits a message |
| `message.revoked` | Counterparty deletes for everyone |
| `message.viewed` | View-once viewed |
| `chat.update` | Chat metadata changes (archived, pinned, mute) |
| `group.participant.update` | Member joined/left/promoted/demoted |
| `presence.update` | Composing / recording / available |
| `webhook.delivery.failed` | Self-event when a delivery transitions to DEAD |
| `campaign.started` / `campaign.completed` / `campaign.target.update` | Campaign lifecycle |
| `optout.added` / `optout.removed` | Opt-out list mutations |
| `poll.vote` | Vote received on a poll you sent |
| `media.processed` | Media pipeline finished a job |

Full schemas: [`reference/webhook-events.md`](../reference/webhook-events.md).

## Local development

Two easy options:

- **webhook.site** — paste the generated URL, you'll see deliveries in real time. Good for inspecting payloads.
- **ngrok / cloudflared** — tunnel `localhost:3000` to a public URL, point your real handler at it.

Set a fake secret while testing — WAPI doesn't care what it is, your verifier does.

## Common issues

- **Signature mismatch** — you parsed JSON before HMAC. Sign over raw bytes.
- **Replays** — your handler isn't deduping on `X-Wapi-Delivery`.
- **All deliveries DEAD** — check the `lastError` column on `WebhookDelivery`. Most often: TLS handshake fail, 4xx from the receiver, or timeout.
- **Events missing** — check `events` filter on the webhook record. Use `["*"]` to widen during debugging.

## Where to next

- [WebSocket](realtime-websocket.md) for low-latency UI consumers.
- [`reference/webhook-events.md`](../reference/webhook-events.md) for the full payload reference.
- [Operations / Runbooks](../operations/runbooks.md) — replaying after an outage.

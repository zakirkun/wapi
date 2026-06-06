# Messaging

How to send and receive messages through WAPI. Every example assumes you have a session API key in `$KEY` and the session id in `$SID`.

```bash
KEY=wapi_...
SID=clxxx...
BASE=http://localhost:3000
```

## Common request shape

All send endpoints accept JSON, return `{ id, waId, status, ts }` on success. `id` is WAPI's cuid, `waId` is WhatsApp's id (use it for edits / deletes / reactions).

| Header | Value |
|---|---|
| `Authorization` | `Bearer $KEY` |
| `Content-Type` | `application/json` |
| `Idempotency-Key` (optional) | any client-generated id; WAPI dedupes within 24h |

## Send text

```bash
curl -s -X POST "$BASE/v1/messages/text" \
  -H "Authorization: Bearer $KEY" \
  -d '{"to":"5511999999999@c.us","body":"hello"}'
```

Optional fields:

| Field | Type | Notes |
|---|---|---|
| `quotedWaId` | string | Reply to that message |
| `mentions` | `string[]` | JIDs to mention; WAPI inserts `@<phone>` if not in body |
| `linkPreview` | bool | Default `true`. Disable for raw URLs |
| `failFastOnCap` | bool | Skip the 5s queue-on-cap window — return 429 immediately |

## Send media

Pass bytes inline as base64. WAPI persists, signs, and ships through wppconnect.

```bash
B64=$(base64 -w0 photo.jpg)
curl -s -X POST "$BASE/v1/messages/media" \
  -H "Authorization: Bearer $KEY" \
  -d "{
    \"to\":\"5511999999999@c.us\",
    \"type\":\"IMAGE\",
    \"mimetype\":\"image/jpeg\",
    \"caption\":\"trip\",
    \"base64\":\"$B64\"
  }"
```

`type` accepts `IMAGE | VIDEO | AUDIO | PTT | DOCUMENT | STICKER`. Document sends require `filename`.

Add `?transcode=1` to run the inbound media pipeline before send (audio→opus, video→h264+faststart). Falls back to original bytes on timeout/fail. See [Media pipeline](media-pipeline.md).

`MEDIA_MAX_BYTES` caps base64 payload size; default 25 MB.

## Send location, contact, list, buttons, poll

```bash
# location
curl -s -X POST "$BASE/v1/messages/location" -H "Authorization: Bearer $KEY" \
  -d '{"to":"...","latitude":-23.55,"longitude":-46.63,"name":"Sao Paulo"}'

# contact card
curl -s -X POST "$BASE/v1/messages/contact" -H "Authorization: Bearer $KEY" \
  -d '{"to":"...","contacts":[{"name":"Ana","phone":"5511988887777"}]}'

# list (WhatsApp interactive list)
curl -s -X POST "$BASE/v1/messages/list" -H "Authorization: Bearer $KEY" \
  -d '{
    "to":"...","title":"Pick one","buttonText":"Open",
    "sections":[{"title":"Drinks","rows":[
      {"id":"a","title":"Coffee"},
      {"id":"b","title":"Tea"}
    ]}]
  }'

# buttons (legacy reply buttons; not all clients render)
curl -s -X POST "$BASE/v1/messages/buttons" -H "Authorization: Bearer $KEY" \
  -d '{"to":"...","body":"Confirm?","buttons":[
    {"id":"yes","text":"Yes"},{"id":"no","text":"No"}
  ]}'

# poll
curl -s -X POST "$BASE/v1/messages/poll" -H "Authorization: Bearer $KEY" \
  -d '{
    "to":"...","question":"Lunch?",
    "options":["Pizza","Sushi","Salad"],
    "selectableCount":1
  }'
```

Poll votes flow as `poll.vote` webhook events; tally is queryable at `/v1/polls/:waId/tally`.

## Edit, delete, react, mark read

Use `waId` (returned on send or carried in inbound webhooks).

```bash
# edit text
curl -s -X PATCH "$BASE/v1/messages/$WAID" -H "Authorization: Bearer $KEY" \
  -d '{"body":"hello (corrected)"}'

# delete for everyone
curl -s -X DELETE "$BASE/v1/messages/$WAID?forEveryone=true" \
  -H "Authorization: Bearer $KEY"

# react
curl -s -X POST "$BASE/v1/messages/$WAID/react" -H "Authorization: Bearer $KEY" \
  -d '{"emoji":"👍"}'   # send empty string "" to remove

# mark a chat as read
curl -s -X POST "$BASE/v1/chats/$JID/read" -H "Authorization: Bearer $KEY"
```

`message.edited` and `message.revoked` events fire on the webhook for state changes you didn't initiate (e.g., the recipient deletes a message they sent you).

## Edit history

WAPI records every edit in `MessageEdit`. Pull the full history:

```bash
curl -s "$BASE/v1/messages/$WAID/edits" -H "Authorization: Bearer $KEY"
```

The current message body always reflects the latest edit; history rows are append-only.

## Receive messages

Two delivery channels — pick whichever fits your stack.

| Channel | Best for |
|---|---|
| Webhook | Long-lived async backends, third-party integrations |
| WebSocket | UIs, dashboards, low-latency consumers |

Both deliver the same `message.received` payload:

```json
{
  "event": "message.received",
  "sessionId": "clxxx...",
  "data": {
    "id": "msg_cuid",
    "waId": "true_5511...@c.us_3EB0...",
    "chatId": "5511999999999@c.us",
    "fromJid": "5511999999999@c.us",
    "toJid": "5511888888888@c.us",
    "direction": "IN",
    "type": "TEXT",
    "body": "hi",
    "ts": "2026-06-05T12:34:56Z"
  }
}
```

Media inbound carries `mediaUrl` (signed) plus `mimetype`, `size`, `sha256`, optional `caption`. View-once messages set `isViewOnce: true` and `viewedAt` once tapped.

See [Webhooks](webhooks.md) and [WebSocket](realtime-websocket.md).

## Query history

```bash
curl -s "$BASE/v1/messages?chatId=5511999999999@c.us&limit=50" \
  -H "Authorization: Bearer $KEY"
```

Pagination: pass `before=<messageId>` to page back, `after=<messageId>` for forward. Filters: `type`, `direction`, `since` (ISO timestamp).

## Idempotency

Send twice with the same `Idempotency-Key` (or campaign target id) → WAPI returns the original message row instead of a duplicate. The unique index `(sessionId, idemKey)` on `Message` enforces this. Use it for any send you might retry.

## Errors

| HTTP | Code | Why |
|---|---|---|
| 400 | `INVALID_INPUT` | Zod schema rejected the body |
| 401 | `UNAUTHORIZED` | Missing or wrong bearer key |
| 404 | `SESSION_NOT_FOUND` | Bad `sessionId` |
| 409 | `SESSION_NOT_CONNECTED` | Status is not `CONNECTED` |
| 413 | `MEDIA_TOO_LARGE` | Base64 payload over `MEDIA_MAX_BYTES` |
| 429 | `RATE_LIMITED` | Anti-ban cap hit; payload includes `retryAfterMs` |
| 451 | `OPTED_OUT` | Recipient is on the session opt-out list |
| 503 | `SESSION_PAUSED` | Anti-ban guard or ban-state pause active |

Full list: [`reference/error-codes.md`](../reference/error-codes.md).

## Where to next

- [Webhooks](webhooks.md) — receive events at your URL.
- [WebSocket](realtime-websocket.md) — receive events as a long-lived stream.
- [Anti-ban](anti-ban.md) — understand `RATE_LIMITED` and `SESSION_PAUSED`.
- [Campaigns](campaigns.md) — send the same template to many recipients safely.

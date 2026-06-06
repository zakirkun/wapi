# Concepts

Read this once. Everything else in the docs builds on these terms.

## Session

A **session** is one WhatsApp account paired to WAPI. Each session has:

- An immutable `id` (cuid) and a unique `name` you choose.
- A bearer **API key** scoped to that session — clients use it to send messages, register webhooks, etc.
- A **status** — `DISCONNECTED`, `PAIRING`, `OPENING`, `CONNECTED`, `CONFLICT`, `BANNED`, `RATE_LIMITED`.
- A **token blob** — wppconnect's authentication payload, persisted in Postgres so restarts don't require re-pairing.
- Per-session anti-ban state — caps, warmup, mimicry, pause.

You create a session, scan its QR PNG with the WhatsApp mobile app, and the session goes from `PAIRING` → `OPENING` → `CONNECTED`. After that you can send and receive messages until you log out, the session conflicts (another device claimed the slot), or WhatsApp bans the number.

## Master key vs session key

| Key | Source | Scope |
|---|---|---|
| Master API key | `MASTER_API_KEY` env var | Session admin: create, list, delete any session. Used to bootstrap. |
| Session API key | Returned by `POST /v1/sessions` | Everything else for that one session. |

Always include `Authorization: Bearer <key>`. Clients should rotate session keys by creating a new session and migrating clients — there is no key-rotation endpoint yet.

## JID

A **JID** (Jabber ID) is WhatsApp's address for any chat or contact:

| Form | Meaning |
|---|---|
| `5511999999999@c.us` | Direct contact (phone number + `@c.us`) |
| `120363025XYZ@g.us` | Group |
| `1234567890@newsletter` | Newsletter / channel |

WAPI accepts JIDs verbatim in `to`, `chatJid`, etc. It does not normalize; pass them as WhatsApp returns them.

## Message

Every inbound and outbound message is persisted in `Message`. The shape:

- `id` — WAPI's cuid (use this for SDK round-trips).
- `waId` — WhatsApp's `true_<jid>_<hash>` id. Use this for edits, deletes, reactions.
- `chatId`, `fromJid`, `toJid` — JIDs.
- `direction` — `IN` or `OUT`.
- `type` — `TEXT`, `IMAGE`, `VIDEO`, `AUDIO`, `PTT`, `DOCUMENT`, `STICKER`, `LOCATION`, `CONTACT`, `REACTION`, `POLL`, `LIST`, `BUTTONS`, `SYSTEM`.
- `status` — `PENDING`, `SENT`, `DELIVERED`, `READ`, `PLAYED`, `FAILED`.
- `mediaUrl` — signed URL when applicable.
- `hasEdits`, `isViewOnce`, `viewedAt`, `thumbnailUrl` — message lifecycle markers.

You query message history with `GET /v1/messages?chatId=&before=&limit=`.

## Webhooks

WAPI delivers events to your URL via signed HTTP POST. You register an URL + an event filter per session. Each delivery gets:

- `X-Wapi-Event` header — event name.
- `X-Wapi-Timestamp` header — Unix seconds.
- `X-Wapi-Signature` header — `sha256=<hex>` HMAC over `<ts>.<rawBody>` using your secret.
- `X-Wapi-Delivery` header — delivery id (idempotency).

Failures retry with exponential backoff: 1m, 5m, 30m, 2h, 12h, 24h. After 6 attempts the delivery moves to `DEAD` in `WebhookDelivery` for inspection.

See [`reference/webhook-events.md`](../reference/webhook-events.md) for the full event catalog.

## WebSocket

WAPI exposes one WebSocket per session at `/v1/sessions/:id/ws`. Auth via subprotocol header (`bearer.<apiKey>, wapi.v1`) or `?token=` query param. The frame protocol is JSON and described in [`guides/realtime-websocket.md`](../guides/realtime-websocket.md).

## Media

Inbound media is downloaded by WAPI, hashed (SHA-256), and stored on disk under `MEDIA_DIR/<sessionId>/<yyyy>/<mm>/<uuid>.<ext>`. Each file has a sidecar `.meta` JSON. WAPI returns a **signed URL** that includes `exp` and `sig` query parameters. Verify the signature server-side before you trust the URL.

Outbound media: pass `base64` + `mimetype` in the request body. WAPI persists it (size-limited via `MEDIA_MAX_BYTES`) and ships bytes through wppconnect.

## Campaign

A **campaign** is a stored bulk message run. It has:

- A `Template` (optional Mustache body + declared variables) or an `inlineBody` with `{{var}}` placeholders.
- A list of `CampaignTarget` rows — one per recipient with optional per-target `vars`.
- A status — `DRAFT`, `SCHEDULED`, `RUNNING`, `PAUSED`, `COMPLETED`, `CANCELLED`, `FAILED`.

You start a campaign and a BullMQ job is enqueued per pending target. The worker renders the template, checks opt-out, dispatches via the same `MessagingService.sendText` path used by direct sends, and marks the target `SENT` / `FAILED` / `OPTED_OUT`. Each campaign target uses an `idemKey = "cmp:<campaignId>:<targetId>"`, so retries never duplicate.

## Opt-out

Per-session opt-out list. WAPI auto-adds a JID when an inbound message body matches a configured keyword (default: `stop`, `unsubscribe`, `cancelar`, `sair`). Campaign workers check the opt-out list before every send and mark the target `OPTED_OUT` when they hit a match.

## Anti-ban

Three layers stack on top of every outbound send:

1. **Rate limiter** (Redis sliding window): per-session minute / hour / day caps + per-recipient cooldown. On cap hit, the request queues for up to 5s before retry; if still capped it returns 429 (or you can pass `failFastOnCap`).
2. **Warmup**: fresh sessions ramp up their daily cap over 6 days using the conservative curve `[20, 40, 80, 160, 320, 500]`. Override per-session via JSON map.
3. **Guards**: burst-fail (5 failures in 60s → pause 5min), I/O ratio (out/in > 5 with min 50 outbound → throttle doubled), ban-state (CONFLICT/BANNED → pause 1y, fire `session.banned`).

Plus mimicry: ±50% jitter on throttle, typing/recording presence before TEXT sends (1-3s), auto mark-read on inbound DMs before reply.

See [Anti-ban guide](../guides/anti-ban.md) for the full model and [`reference/error-codes.md`](../reference/error-codes.md) for `RATE_LIMITED` and `SESSION_PAUSED`.

## Where data lives

| Data | Where |
|---|---|
| Session metadata, tokens, messages, chats, contacts, groups | PostgreSQL |
| Media bytes | Local filesystem (`MEDIA_DIR`) |
| Webhook delivery queue, campaign jobs, media jobs, anti-ban counters | Redis (BullMQ + plain keys) |
| Chromium per-session profile | Local filesystem (`CHROMIUM_PROFILES_DIR`) |

For stateless clients, all you need is the session API key and the WAPI base URL. Everything else is server-side.

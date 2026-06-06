# Sessions

A session is one paired WhatsApp account. This guide covers the full lifecycle: create, pair, monitor, recover, delete.

## Lifecycle

```mermaid
stateDiagram-v2
  [*] --> DISCONNECTED: POST /v1/sessions
  DISCONNECTED --> PAIRING: POST /sessions/:id/start
  PAIRING --> OPENING: QR scanned
  OPENING --> CONNECTED: handshake done
  CONNECTED --> DISCONNECTED: logout / restart
  CONNECTED --> CONFLICT: another device claimed slot
  CONNECTED --> BANNED: WhatsApp ban
  CONNECTED --> RATE_LIMITED: anti-ban pause
  RATE_LIMITED --> CONNECTED: pause cleared
  CONFLICT --> [*]: re-create with new number
  BANNED --> [*]: re-create with new number
```

Status semantics:

| Status | What you can do |
|---|---|
| `DISCONNECTED` | Start it, delete it. No sends. |
| `PAIRING` | Fetch QR; status moves on scan. No sends. |
| `OPENING` | Wait. Handshake in progress. No sends. |
| `CONNECTED` | Full data plane available. |
| `RATE_LIMITED` | Anti-ban pause. Sends return 503 until cleared. |
| `CONFLICT` | Slot stolen by another device. Re-pair or delete. |
| `BANNED` | Number flagged by WhatsApp. Replace. |

## Create

```bash
curl -s -X POST "$BASE/v1/sessions" \
  -H "Authorization: Bearer $MASTER_API_KEY" \
  -d '{"name":"support-line"}'
```

Response carries the session id and the generated **session API key** (`apiKey`). Save the key — you cannot read it again. From here on use the session key for everything except creating/listing/deleting sessions.

`name` is unique server-wide and used for logs. Anything human-readable works.

## List

```bash
curl -s "$BASE/v1/sessions" -H "Authorization: Bearer $MASTER_API_KEY"
```

Returns all sessions and their current status. The session API keys are **not** included.

## Start (request a QR)

```bash
curl -s -X POST "$BASE/v1/sessions/$SID/start" -H "Authorization: Bearer $KEY"
```

WAPI launches Chromium for that session, opens WhatsApp Web, and asks for a pairing QR. Status moves to `PAIRING` within a few seconds.

If the session was previously paired and the token blob is still valid, status moves directly to `OPENING` then `CONNECTED` without QR.

## Fetch QR

```bash
curl -s "$BASE/v1/sessions/$SID/qr" -H "Authorization: Bearer $KEY" -o qr.png
```

Returns a PNG. Open it on the host you're operating from and scan with WhatsApp on your phone (Settings → Linked Devices → Link a Device).

QRs rotate roughly every 20 seconds. Just re-fetch.

If you already polled this session, `session.qr` webhooks/WS frames carry the same base64 image as it refreshes — so you don't have to poll.

## Status checks

```bash
curl -s "$BASE/v1/sessions/$SID" -H "Authorization: Bearer $KEY"
```

Response includes status, last error, paired phone number, and timestamps for the most recent state transitions.

`/v1/sessions/$SID/limits` gives the live anti-ban view (caps, current usage, pause state). `/healthz` is process-level only — not a session check.

## Recovering a session

| State | What to do |
|---|---|
| `DISCONNECTED` after restart | `POST /sessions/:id/start` — token is reused, no QR needed |
| `PAIRING` stuck > 2 min | Phone-side QR not scanned. Refetch `/qr` and try again. |
| `OPENING` stuck > 30s | Network or WhatsApp Web hiccup. `POST /start` again. |
| `CONFLICT` | Another device (web/desktop) claimed the slot. Open WhatsApp on phone → Linked Devices → log out the rogue device → `POST /start`. |
| `BANNED` | Number is gone. Replace it; create a new session. |
| `RATE_LIMITED` | Anti-ban paused. Inspect `/limits.pausedReason`. Wait or `POST /resume`. |

## Pause / resume

```bash
# pause for 30 minutes
curl -s -X POST "$BASE/v1/sessions/$SID/pause" \
  -H "Authorization: Bearer $KEY" \
  -d '{"durationMs":1800000,"reason":"manual cooldown"}'

# resume immediately
curl -s -X POST "$BASE/v1/sessions/$SID/resume" -H "Authorization: Bearer $KEY"
```

Pause is the operator's hammer for "stop sending right now". Anti-ban guards use the same field internally.

## Delete

```bash
curl -s -X DELETE "$BASE/v1/sessions/$SID" -H "Authorization: Bearer $MASTER_API_KEY"
```

This:

- Logs out the WhatsApp Web slot if connected.
- Closes Chromium for that session.
- Cascades: deletes messages, chats, contacts, groups, webhooks, deliveries, campaigns, templates, opt-outs, media jobs, and the auth token blob.
- Removes the per-session Chromium profile from disk.

This is irreversible. Back up first if you need history.

## Restart behaviour

On WAPI restart, every session row is read at boot. If `status` was `CONNECTED`, WAPI tries to resume from the persisted token. The Chromium profile lives at `CHROMIUM_PROFILES_DIR/<sessionId>/`; the auth token sits in `Session.tokenBlob` (encrypted at rest by Postgres if you configured it).

Sessions in `BANNED` or `CONFLICT` stay paused. Sessions in `DISCONNECTED` stay disconnected — call `start` to bring them up.

Graceful shutdown drains the BullMQ queues, closes WS connections, and flushes the auth tokens. SIGTERM with 30s grace is enough; SIGKILL after a long stall risks an out-of-date token.

## Multiple sessions

WAPI is single-tenant but multi-session. Practical limits per host:

| Resource | Per session |
|---|---|
| RAM | ~250-400 MB (Chromium) |
| CPU | Low at idle, spikes during media |
| Postgres connections | 1 (pooled) |
| Redis pub/sub | shared |

A 4-vCPU / 8 GB host comfortably runs 8-12 sessions if media volume is moderate. See [Operations / Scaling](../operations/scaling.md).

## Common issues

- **`SESSION_NOT_FOUND`** — wrong id or master key trying to use a deleted session.
- **`SESSION_NOT_CONNECTED`** — sends called while status is `PAIRING`/`OPENING`/`DISCONNECTED`. Wait for `CONNECTED`.
- **QR endpoint returns 409** — session is not in `PAIRING`. Call `start` first.
- **Session keeps falling to `CONFLICT`** — another linked device (likely WhatsApp Web in a browser tab somewhere) is logging in. Use Linked Devices on the phone to remove all extras.

## Where to next

- [Anti-ban](anti-ban.md) — what `RATE_LIMITED` means and how to clear it.
- [Operations / Runbooks](../operations/runbooks.md) — incident playbooks.
- [Concepts](../getting-started/concepts.md) — master key vs session key.

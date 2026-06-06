# Error codes

Every error WAPI returns carries a stable `code` string in the JSON body. Use the code, not the HTTP status, for branching — statuses can be reused across codes.

```json
{
  "error": {
    "code": "RATE_LIMITED",
    "message": "minute cap reached",
    "details": { "bucket": "minute", "retryAfterMs": 38201 }
  },
  "requestId": "req_..."
}
```

`requestId` matches the `X-Request-Id` response header — always include it in bug reports.

## HTTP 4xx

### 400 Bad request

| Code | Meaning | Common cause |
|---|---|---|
| `INVALID_INPUT` | Zod schema rejected the body | Field types, required fields missing |
| `INVALID_JID` | Malformed JID | Missing `@c.us` / `@g.us` / `@newsletter` suffix |
| `INVALID_ENUM` | Enum value not in the allowed set | `type: "TEXT"` typo |
| `TEMPLATE_VARS_MISSING` | Declared variables not satisfied | Target's `vars` omits a key |
| `POLL_INVALID_OPTIONS` | Poll options duplicate, too few, or too many | Less than 2, more than 12, dupes |
| `MEDIA_INVALID_MIME` | Mimetype not allowed for that send type | `image/svg+xml` to an `IMAGE` send |
| `WS_BAD_FRAME` | Malformed JSON or unknown `op` | WS only |

### 401 Unauthorized

| Code | Meaning |
|---|---|
| `UNAUTHORIZED` | Missing/invalid bearer key |
| `WS_AUTH_FAILED` | WS subprotocol/query token failed (close 4401) |

### 403 Forbidden

| Code | Meaning |
|---|---|
| `FORBIDDEN` | Generic ACL denial |
| `MASTER_KEY_REQUIRED` | Endpoint needs the master key, session key supplied |
| `WRONG_SESSION` | Session key targeting another session id |
| `NEWSLETTER_NOT_OWNER` | Trying to post or edit a newsletter you don't own |

### 404 Not found

| Code | Meaning |
|---|---|
| `SESSION_NOT_FOUND` | `:sessionId` doesn't exist |
| `MESSAGE_NOT_FOUND` | `:waId` doesn't exist for this session |
| `CAMPAIGN_NOT_FOUND` | `:campaignId` doesn't exist |
| `TEMPLATE_NOT_FOUND` | `:templateId` doesn't exist |
| `WEBHOOK_NOT_FOUND` | `:webhookId` doesn't exist |
| `MEDIA_NOT_FOUND` | `mediaRef` not on disk |
| `MEDIA_JOB_NOT_FOUND` | `:jobId` doesn't exist |
| `OPTOUT_NOT_FOUND` | `:jid` not on the opt-out list |

### 409 Conflict

| Code | Meaning |
|---|---|
| `SESSION_NOT_CONNECTED` | Status is not `CONNECTED` for a send |
| `SESSION_ALREADY_STARTING` | `start` while already pairing/opening |
| `CAMPAIGN_INVALID_STATE` | e.g. `start` on a `RUNNING` campaign |
| `TEMPLATE_NAME_TAKEN` | Unique `(sessionId, name)` violated |
| `CANNOT_DELETE_TEMPLATE_IN_USE` | Campaign references this template |
| `COMMUNITY_GROUP_ALREADY_LINKED` | Group is already a community sub-group |

### 410 Gone

| Code | Meaning |
|---|---|
| `MEDIA_JOB_FAILED` | Job terminally failed; outputs unavailable |

### 413 Payload too large

| Code | Meaning |
|---|---|
| `MEDIA_TOO_LARGE` | Base64 over `MEDIA_MAX_BYTES` |
| `WS_BUFFER_OVERFLOW` | Critical event dropped (close 4413) |

### 422 Unprocessable

| Code | Meaning |
|---|---|
| `INVALID_RECIPIENT` | WhatsApp says the JID isn't on WhatsApp |
| `RECIPIENT_NOT_REACHABLE` | Group/community member with no shared chat |

### 429 Too many requests

| Code | Meaning | Details |
|---|---|---|
| `RATE_LIMITED` | Anti-ban cap hit | `bucket`: `minute`/`hour`/`day`/`cooldown`, `retryAfterMs` |

`retryAfterMs` is conservative — wait at least that long, plus a small jitter, before retrying.

### 451 Unavailable for legal reasons

| Code | Meaning |
|---|---|
| `OPTED_OUT` | Recipient is on the per-session opt-out list |

## HTTP 5xx

### 500 Internal server error

| Code | Meaning |
|---|---|
| `INTERNAL` | Unhandled exception (logged with stack) |
| `GATEWAY_ERROR` | wppconnect raised an unexpected error |
| `STORAGE_ERROR` | Filesystem write/read failed |
| `DB_ERROR` | Postgres failure not classified as 4xx |

### 502 Bad gateway

| Code | Meaning |
|---|---|
| `GATEWAY_TIMEOUT` | wppconnect call exceeded `GATEWAY_TIMEOUT_MS` |

### 503 Service unavailable

| Code | Meaning |
|---|---|
| `SESSION_PAUSED` | Anti-ban guard or manual pause active |
| `SESSION_BANNED` | Session is in `BANNED` or `CONFLICT` |
| `MEDIA_PIPELINE_TIMEOUT` | Outbound `?transcode=1` await timed out |
| `DEPENDENCY_DOWN` | Postgres or Redis is unreachable |

`SESSION_PAUSED` includes `pausedUntil` and `pausedReason` in `details`.

## WebSocket close codes

| Code | Reason |
|---|---|
| `1000` | Normal close |
| `4400` | Bad frame (`WS_BAD_FRAME`) |
| `4401` | Auth failure (`WS_AUTH_FAILED`) |
| `4403` | Wrong session for this key |
| `4408` | Heartbeat timeout |
| `4413` | Critical event buffer overflow (`WS_BUFFER_OVERFLOW`) |
| `4500` | Server error |

## Webhook delivery failures

These don't return to the original caller — they're recorded on `WebhookDelivery`.

| Field | Meaning |
|---|---|
| `status=DEAD` | All retries exhausted |
| `lastError.code` | `HTTP_4xx`, `HTTP_5xx`, `TIMEOUT`, `TLS_ERROR`, `CONNECT_REFUSED` |
| `lastError.message` | Verbatim from the HTTP layer |

`webhook.delivery.failed` self-event fires on transition to `DEAD` (caveat: the receiver of that event is also a webhook — to avoid loops, your `webhook.delivery.failed` handler should never itself emit anything that re-fires).

## Error handling cookbook

### Retry vs give up

| Code | Retry? | How |
|---|---|---|
| `RATE_LIMITED` | yes | Wait `retryAfterMs` + jitter |
| `SESSION_PAUSED` | yes, slowly | Poll `/sessions/:id` for status, retry when `CONNECTED` |
| `GATEWAY_TIMEOUT` | yes | Same idem-key; up to 3× with exp backoff |
| `INVALID_RECIPIENT` | no | Number isn't on WhatsApp; remove from list |
| `OPTED_OUT` | no | Recipient asked to stop; never retry |
| `INVALID_INPUT` | no | Fix the request body |
| `SESSION_BANNED` | no | New session, new number |
| `MEDIA_TOO_LARGE` | no | Compress before resend |

Always reuse the same `Idempotency-Key` on retries — the `(sessionId, idemKey)` index dedupes server-side.

### Branch on code, not status

```ts
if (err.code === "RATE_LIMITED")           backoffAndRetry(err.details.retryAfterMs);
else if (err.code === "OPTED_OUT")          markUnsubscribed(jid);
else if (err.code === "INVALID_RECIPIENT")  removeFromList(jid);
else if (err.code === "SESSION_PAUSED")     waitForResume(sessionId);
else if (err.status >= 500)                 retryLater();
else                                        log(err); // 4xx: fix and don't retry
```

## Where to next

- [Webhooks guide](../guides/webhooks.md) — DLQ + replay for delivery failures.
- [Anti-ban guide](../guides/anti-ban.md) — `RATE_LIMITED` and `SESSION_PAUSED`.
- [`reference/env-vars.md`](env-vars.md) — knobs that affect timeouts and limits.

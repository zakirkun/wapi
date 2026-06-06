# Message flow

The two paths every message takes through WAPI: outbound (you → recipient) and inbound (recipient → you). Both touch a small, predictable set of components.

## Outbound

```mermaid
sequenceDiagram
  participant C as Client
  participant H as HTTP route
  participant Auth as Auth middleware
  participant M as MessagingService
  participant SR as ISessionRepo
  participant RL as IRateLimiter
  participant GD as GuardService
  participant MIM as MimicryService
  participant MR as IMessageRepo
  participant G as IWppGateway
  participant WA as WhatsApp Web
  participant BUS as DomainEventBus
  participant WQ as IWebhookQueue
  participant WS as IWsServer

  C->>H: POST /v1/messages/text {to, body}
  H->>Auth: verify bearer
  Auth-->>H: session ctx
  H->>M: send(sessionId, dto)

  M->>SR: byId(sessionId)
  M->>M: pause guard (pausedUntil > now → throw SESSION_PAUSED)
  M->>SR: read effective caps + warmup curve
  M->>RL: acquire(sessionId, jid, opts)

  alt cap hit, waitMs <= 5000
    RL-->>M: queue + retry
  else cap hit, waitMs > 5000 / failFastOnCap
    RL-->>M: { allowed: false, bucket, waitMs }
    M-->>H: throw RateLimited(retryAfterMs=waitMs)
    H-->>C: 429 RATE_LIMITED
  end

  M->>MR: insert PENDING with idemKey

  alt idemKey clash
    MR-->>M: existing row
    M-->>H: 200 with prior {id, waId, status}
  else fresh
    MR-->>M: { id }
  end

  M->>MIM: typingPresence(jid, 1-3s) [if TEXT]
  M->>G: sendText(sessionId, jid, body)
  G->>WA: wppconnect Inject
  WA-->>G: ack { waId }
  G-->>M: { waId }
  M->>MR: update SENT, waId, ts
  M->>GD: reportSuccess(sessionId)
  M->>GD: reportOutbound(sessionId, jid)
  M->>BUS: publish message.sent { id, waId, ... }
  BUS->>WQ: enqueue webhook delivery (per matching webhook)
  BUS->>WS: broadcast WS frame to subscribers
  M-->>H: 200 { id, waId, status: SENT }
```

### Failure branches

| Step | Failure | Outcome |
|---|---|---|
| `acquire` | All buckets capped | `429 RATE_LIMITED` with `retryAfterMs` |
| `OptOutRepo.has` (campaign path) | Match | `OPTED_OUT` target, no gateway call |
| `MR.insert` | Idem-key collision | Return existing row idempotently |
| `gateway.sendText` | Network/timeout | `MR.update` to `FAILED`, `errorCode=GW_TIMEOUT`. `GuardService.reportFailure()` increments burst-fail counter. |
| `gateway.sendText` | Recipient invalid (`is_invalid_jid`) | `MR.update` to `FAILED`, `errorCode=INVALID_RECIPIENT`. Anti-ban guard does **not** count this against burst-fail. |
| Burst-fail threshold | 5 fails / 60s | Session paused 5min, status → `RATE_LIMITED`, `session.paused` webhook |

### Idempotency

The `(sessionId, idemKey)` unique index on `Message` is the source of truth.

Sources of `idemKey`:

- Client `Idempotency-Key` header.
- Campaign worker auto-generates `cmp:<campaignId>:<targetId>`.
- If neither, WAPI synthesises a one-time uuid (still durable for 24h via the index).

A duplicate insert returns the existing row's `{ id, waId, status }` — the client sees a successful response, but the gateway is **not** called twice.

## Inbound

```mermaid
sequenceDiagram
  participant WA as WhatsApp Web
  participant G as WppConnectGateway
  participant IES as InboundEventService
  participant MR as IMessageRepo
  participant ME as IMessageEditRepo
  participant PV as IPollVoteRepo
  participant OK as IOptOutKeywordRepo
  participant OO as IOptOutRepo
  participant MS as IMediaStore
  participant MQ as IMediaPipelineQueue
  participant GD as GuardService
  participant BUS as DomainEventBus
  participant WQ as IWebhookQueue
  participant WS as IWsServer

  WA-->>G: incoming message event
  G->>G: normalize → InboundMessage DTO
  G->>IES: onMessage(InboundMessage)

  IES->>MR: upsert by waId

  opt message has media
    IES->>MS: put(bytes, mime) → ref
    IES->>MR: set mediaUrl (signed)
    IES->>MQ: enqueue THUMBNAIL / TRANSCODE_*
  end

  opt message is poll vote
    IES->>PV: upsert(sessionId, pollWaId, voterJid, selectedIds)
  end

  opt message is edit
    IES->>ME: append { waId, prevBody, newBody, editedAt }
    IES->>MR: set hasEdits=true, body=newBody
  end

  opt direction=IN and type=TEXT
    IES->>OK: keywords for sessionId
    alt body matches keyword
      IES->>OO: upsert(source=keyword, jid)
      IES->>BUS: publish optout.added
    end
  end

  IES->>GD: reportInbound(sessionId, jid)
  IES->>BUS: publish message.received
  BUS->>WQ: enqueue webhook delivery
  BUS->>WS: broadcast WS frame
```

### What InboundEventService does (and doesn't)

**Does:**

- Normalises the gateway's loose event shape into the strict domain DTO.
- Persists the canonical row in `Message`.
- Side-effects: opt-out keyword auto-add, edit history append, poll vote upsert, view-once flag, media pipeline enqueue.
- Reports inbound to `GuardService` for I/O ratio bookkeeping.
- Publishes one event to the bus per fact (one inbound message → one `message.received`).

**Doesn't:**

- Reply or auto-acknowledge (that's the operator's choice).
- Call the gateway. Inbound is read-only.
- Throw on duplicates — uses upsert by `waId`.

## Edit / revoke / react / view-once

These all flow through the same gateway → `InboundEventService` path:

| Gateway event | InboundEventService action | Bus event |
|---|---|---|
| `message.edited` | Append `MessageEdit`, update `Message.body`, set `hasEdits=true` | `message.edited` |
| `message.revoked` | Mark `Message.deleted=true`, keep row | `message.revoked` |
| `message.reaction` | Upsert `MessageReaction(waId, fromJid, emoji)` | `message.reaction` |
| `message.viewed` | Set `Message.viewedAt` | `message.viewed` |

The data model preserves history: edits are append-only, deletes are tombstone flags. You can always reconstruct what a message was at any point.

## Ack lifecycle

WhatsApp emits ack updates as the message moves toward the recipient:

```
PENDING (WAPI inserted) → SENT (server-acked) → DELIVERED (device-acked) → READ (recipient opened) → PLAYED (audio only)
```

`gateway.on('message.ack')` fires for every transition. `InboundEventService` updates `Message.status`, publishes `message.ack`. Most clients only care about `READ` and `FAILED` — filter with the `events` array on your webhook.

A failed-on-server send (`message.ack` with `FAILED`) increments the burst-fail counter just like a sync failure does.

## Reconciliation on boot

Crashes between gateway dispatch and DB update would leave a `PENDING` row with no `waId`. On boot, `MessagingService.reconcilePending()`:

1. Loads `Message` rows with `status=PENDING` older than 30s.
2. For each, asks the gateway whether a message with the synthesised idem trace exists.
3. If yes → updates to `SENT` with the discovered `waId`.
4. If no → marks `FAILED` with `errorCode=RECONCILE_LOST`.

This runs once at startup and as a hourly cron. It bounds duplicate-send risk to the moment between gateway call and DB update — small, but non-zero in any distributed system.

## Where to next

- [Anti-ban flow](anti-ban-flow.md) — the rate-limiter / warmup / guard sequencing in detail.
- [Code map](code-map.md) — the actual files touched in each step.
- [Operations / Runbooks](../operations/runbooks.md) — what to do when reconcile starts marking things FAILED.

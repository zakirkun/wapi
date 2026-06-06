# Anti-ban flow

The exact sequence of checks WAPI runs on every outbound send, with the data structures behind each. This is the [Anti-ban guide](../guides/anti-ban.md) at the implementation level.

## The full check sequence

```mermaid
flowchart TD
  Start([MessagingService.send])
  P{pausedUntil > now?}
  P_Yes[throw SESSION_PAUSED]
  Caps[Compute effective caps:<br>min minuteCap / hourlyCap / dailyCap·warmup]
  RL[IRateLimiter.acquire]
  RL_Hit{allowed?}
  Wait{waitMs <= 5000<br>and !failFastOnCap?}
  Sleep[await waitMs + jitter]
  Retry[acquire again]
  Reject429[throw RATE_LIMITED]
  IO[GuardService.checkIoRatioCheap]
  IO_Tight[double jitter, halve effective minuteCap for 1h]
  Mim[MimicryService.typingPresence<br>1-3s composing/recording]
  Insert[MessageRepo.insert PENDING with idemKey]
  Idem{idem clash?}
  IdemReturn[return existing row]
  Send[gateway.sendText]
  SendOk{success?}
  Update[MessageRepo.update SENT, waId]
  Success[GuardService.reportSuccess<br>reportOutbound]
  Fail[MessageRepo.update FAILED]
  GuardF[GuardService.reportFailure]
  Burst{5 fails / 60s?}
  Pause5[setPause now+5min, reason=burst_fail<br>status=RATE_LIMITED]
  Done([200 / 4xx])

  Start --> P
  P -- yes --> P_Yes --> Done
  P -- no --> Caps --> RL --> RL_Hit
  RL_Hit -- yes --> IO --> Mim
  RL_Hit -- no --> Wait
  Wait -- yes --> Sleep --> Retry --> RL_Hit
  Wait -- no --> Reject429 --> Done
  IO -- ratio>5 --> IO_Tight --> Mim
  Mim --> Insert --> Idem
  Idem -- yes --> IdemReturn --> Done
  Idem -- no --> Send --> SendOk
  SendOk -- yes --> Update --> Success --> Done
  SendOk -- no --> Fail --> GuardF --> Burst
  Burst -- yes --> Pause5 --> Done
  Burst -- no --> Done
```

## Layer 1 — Rate limiter

### Keys

```
wapi:rl:m:<sid>     sliding window — last 60s
wapi:rl:h:<sid>     last 3600s
wapi:rl:d:<sid>     last 86400s
wapi:rl:cd:<sid>:<jid>   ttl key
```

### Acquire algorithm

```
NOW := server time, ms
JITTER := unif(-jitterPct, +jitterPct) * baseDelay   (applied later by mimicry)

For each window in [m=60s, h=3600s, d=86400s]:
    ZREMRANGEBYSCORE wapi:rl:<w>:<sid> -inf NOW-window*1000
    count = ZCOUNT wapi:rl:<w>:<sid> -inf +inf
    cap   = effectiveCap(window, session, warmup)
    if count >= cap:
        oldest = ZRANGE wapi:rl:<w>:<sid> 0 0 WITHSCORES
        waitMs = oldest.score + window*1000 - NOW
        return { allowed: false, bucket: <w>, waitMs }

cooldownTtl = PTTL wapi:rl:cd:<sid>:<jid>
if cooldownTtl > 0:
    return { allowed: false, bucket: "cooldown", waitMs: cooldownTtl }

# All checks passed — record the send
ZADD wapi:rl:m:<sid> NOW NOW
ZADD wapi:rl:h:<sid> NOW NOW
ZADD wapi:rl:d:<sid> NOW NOW
SET  wapi:rl:cd:<sid>:<jid> 1 PX (recipientCooldownSec*1000)
return { allowed: true, usage: { minute, hour, day } }
```

The four operations that record the send happen in a single `MULTI`/`EXEC` so a partial state is impossible.

### Why sorted sets

A sorted set with score=timestamp gives an exact sliding window for free: `ZREMRANGEBYSCORE` ages out, `ZCOUNT` is the live count, `ZRANGE 0 0` gives the oldest entry to compute the next-slot wait. No bucketed fudging.

### Queue-on-cap

If `waitMs <= 5000` and the caller didn't pass `failFastOnCap=true`, the service `await`s `waitMs + jitter`, then re-acquires once. The retry uses the same algorithm — if a competing request raced in, you get `429` on the second attempt.

This buys ~5s of grace for transient bursts without making the API server hold the connection forever. Anything longer surfaces as 429 with `retryAfterMs` so the client can implement its own backoff.

## Layer 2 — Warmup

### Curve

```
DEFAULT_CURVE = [20, 40, 80, 160, 320, 500]
```

`day = floor((now - warmupStartedAt) / 24h) + 1`. Bounded to `[1, curve.length]`.

`effectiveDailyCap = min(curve[day - 1], session.dailyCap)`.

After day 6 the curve releases — `effectiveDailyCap = session.dailyCap`.

### Override

```bash
PATCH /v1/sessions/:id/warmup
{
  "enabled": true,
  "override": { "1": 10, "2": 25, "3": 50, ... }
}
```

The override map replaces the array. `WarmupService.computeCap` uses the override if present, falling back to default.

### Disabling

`{ enabled: false }` short-circuits to `session.dailyCap`. Use only on aged trusted numbers.

`warmupStartedAt` is set on first transition to `CONNECTED`. If you delete and recreate a session, warmup restarts from day 1.

## Layer 3 — Guards

### Burst-fail

In-memory counter per session, evicted after 60s. On every `reportFailure`:

```
list = burstFailMap.get(sid) ?? []
list = list.filter(t => now - t < 60_000)
list.push(now)
burstFailMap.set(sid, list)
if list.length >= 5:
  sessionRepo.setPause(sid, now + 5*60*1000, "burst_fail")
  sessionRepo.setStatus(sid, "RATE_LIMITED")
  bus.publish("session.paused", { sid, reason: "burst_fail", until })
```

Reset only by status moving to `CONNECTED` again or pause expiring.

The counter is in-memory by design — if WAPI restarts, the counter resets, but `pausedUntil` in Postgres is durable, so a paused session stays paused across restarts.

### I/O ratio

Cron at 60s intervals walks every CONNECTED session:

```
for each session sid:
    out = ZCOUNT wapi:rl:d:<sid> -inf +inf
    in  = inboundCounter[sid] (sliding 24h, in-memory)
    if out >= 50 and out / max(in, 1) > 5:
      mark session ratio-tight: jitterPct *= 2, effective minuteCap /= 2 for 1h
      bus.publish("session.throttled", { sid, ratio: out/in })
    else if was tight and ratio < 4:
      restore: clear tight flag
      bus.publish("session.resumed", { sid })
```

The "tight" flag lives in `Session.meta` so it survives restarts.

The `out/in > 5` threshold is empirically the boundary where WhatsApp starts flagging the account. Tune `IO_RATIO_THRESHOLD` to suit your traffic profile.

### Ban-state

`gateway.on('session.status')` listens for `CONFLICT` / `BANNED`:

```
if status in ["CONFLICT", "BANNED"]:
    sessionRepo.setStatus(sid, status)
    sessionRepo.setPause(sid, now + 365*24*3600*1000, "ban_state")
    bus.publish("session.banned", { sid, reason: status })
```

A 1-year pause is effectively "stop sending forever". Recovery requires `DELETE /v1/sessions/:id` + creating a fresh one — usually with a new phone number.

## Mimicry

Three pieces, all best-effort.

### Jitter

```
delay = baseDelay * (1 + (Math.random() * 2 - 1) * jitterPct/100)
```

Default `jitterPct=50`. Applied to:

- The queue-on-cap `await waitMs`.
- The `typingPresence` duration.
- The pre-send pause for any send (not just text).

### Typing / recording presence

```
TEXT      → composing 1-3s before send
AUDIO/PTT → recording 1-3s before send
others    → no presence
```

`gateway.presence(sid, jid, "composing", durMs)` then `await durMs` then send. The duration is uniform random in `[1000, 3000]`.

### Auto mark-read on inbound DMs

When an outbound send replies in a DM where the most recent message is unread inbound, `gateway.markRead(sid, chatJid)` runs first.

This emulates real human behaviour — you read the message before replying. Skipped for groups (too noisy) and for sends that don't reference the chat in question.

## State machine on session pause

```mermaid
stateDiagram-v2
  [*] --> CONNECTED
  CONNECTED --> RATE_LIMITED: burst_fail / manual_pause
  RATE_LIMITED --> CONNECTED: pausedUntil < now / POST /resume
  CONNECTED --> CONFLICT: gateway.session.status
  CONNECTED --> BANNED: gateway.session.status
  CONFLICT --> [*]: delete + recreate
  BANNED --> [*]: delete + recreate
```

`pausedUntil` is the durable signal; `status=RATE_LIMITED` is the cosmetic mirror. The pause guard at the top of `MessagingService.send` is the only thing the request path checks — `status` is informational.

## Inspecting state

```bash
GET /v1/sessions/:id/limits
```

Returns the live picture:

```json
{
  "minuteCap": 20, "hourlyCap": 250, "dailyCap": 1000,
  "warmup": { "enabled": true, "day": 3, "effectiveDailyCap": 80 },
  "mimicry": { "enabled": true, "jitterPct": 50 },
  "ratioTight": false,
  "pausedUntil": null, "pausedReason": null,
  "usage": { "minute": 4, "hour": 47, "day": 312 },
  "lastBurstFail": null
}
```

This is what dashboards should poll.

## Where to next

- [Anti-ban guide](../guides/anti-ban.md) — operational tuning.
- [Code map](code-map.md) — file pointers (`infra/antiban/*`).
- [Ports & adapters](ports-and-adapters.md) — `IRateLimiter` and `GuardService`.

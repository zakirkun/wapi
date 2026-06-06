# Anti-ban

WhatsApp aggressively bans numbers that look like spam — sudden volume spikes, identical messages to many recipients, no inbound traffic, repeated send failures. WAPI ships an opinionated anti-ban layer to keep your sessions alive.

This guide explains every layer, what it costs, and how to tune it. Read [`getting-started/concepts.md`](../getting-started/concepts.md) first if you haven't.

## The three layers

```mermaid
flowchart TD
  Send[Outbound send call]
  Pause{Session paused?}
  Cap{Within cap?}
  Cool{Recipient<br>cooldown clear?}
  Mim[Mimicry: jitter +<br>typing presence]
  WA[Send via wppconnect]
  Guard[Guard: record success/fail,<br>check I/O ratio]

  Send --> Pause
  Pause -- yes --> Reject503[503 SESSION_PAUSED]
  Pause -- no --> Cap
  Cap -- no, queue 5s --> Cap
  Cap -- still no --> Reject429[429 RATE_LIMITED]
  Cap -- yes --> Cool
  Cool -- no --> Reject429
  Cool -- yes --> Mim
  Mim --> WA
  WA --> Guard
  Guard --> Done[200 OK + waId]
```

Three things stack on every outbound send:

1. **Rate limiter** — sliding-window caps + per-recipient cooldown.
2. **Warmup** — daily cap ramps up over ~6 days for fresh sessions.
3. **Guards** — burst-fail, I/O ratio, ban-state.

Plus mimicry on the happy path: jitter + typing/recording presence + auto mark-read.

## Layer 1 — Rate limiter

Backed by Redis sorted sets. Per-session keys:

```
wapi:rl:m:<sid>   ZADD score=now    cap=minuteCap (default 20)
wapi:rl:h:<sid>   ZADD score=now    cap=hourlyCap (default 250)
wapi:rl:d:<sid>   ZADD score=now    cap=dailyCap  (default 1000, capped by warmup)
```

Per-recipient cooldown:

```
wapi:rl:cd:<sid>:<jid>   PX TTL = recipientCooldownSec * 1000
```

A send must satisfy all four checks. On miss, WAPI:

1. Computes the `waitMs` until the soonest expiry.
2. If `waitMs <= 5000` and `failFastOnCap` is not set, queues the request and retries.
3. If `waitMs > 5000` (or `failFastOnCap=true`), returns `429 RATE_LIMITED` with `retryAfterMs`.

### Defaults

| Setting | Default | Notes |
|---|---|---|
| `minuteCap` | 20 | Hard ceiling on bursts |
| `hourlyCap` | 250 | Mid-window |
| `dailyCap` | 1000 | Warmup may lower this |
| `recipientCooldownSec` | 30 | One message every 30s per recipient |

### Tune

```bash
curl -s -X PATCH "$BASE/v1/sessions/$SID/limits" \
  -H "Authorization: Bearer $KEY" \
  -d '{"minuteCap":15,"hourlyCap":200,"dailyCap":800,"recipientCooldownSec":45}'
```

Lower than defaults = safer. Higher than defaults = riskier. Trusted, aged numbers tolerate more; brand-new numbers should sit below.

### Inspect usage

```bash
curl -s "$BASE/v1/sessions/$SID/limits" -H "Authorization: Bearer $KEY"
```

Returns current cap settings and live counters per bucket.

## Layer 2 — Warmup

A fresh session has the conservative curve:

```
day 1: 20    day 2: 40    day 3: 80
day 4: 160   day 5: 320   day 6+: 500 (or configured dailyCap, whichever is lower)
```

Computed on every send: `effectiveDailyCap = min(curve[day], session.dailyCap)`. After day 6 the curve releases, and `dailyCap` is the only ceiling.

`warmupStartedAt` is set automatically when a session first transitions to `CONNECTED`. Override per-session:

```bash
curl -s -X PATCH "$BASE/v1/sessions/$SID/warmup" \
  -H "Authorization: Bearer $KEY" \
  -d '{"enabled":true,"override":{"1":10,"2":25,"3":50,"4":120,"5":250,"6":400}}'
```

Disable warmup entirely:

```bash
curl -s -X PATCH "$BASE/v1/sessions/$SID/warmup" \
  -H "Authorization: Bearer $KEY" \
  -d '{"enabled":false}'
```

You should only disable warmup for trusted numbers that have been sending for weeks already.

## Layer 3 — Guards

Three orthogonal protections. Any of them can pause the session.

### Burst-fail

Tracks send failures (gateway error, timeout, recipient invalid). On **5 failures within 60 seconds**:

- Status moves to `RATE_LIMITED`.
- `pausedUntil = now + 5min`, `pausedReason = "burst_fail"`.
- Subsequent sends return `503 SESSION_PAUSED` until the pause clears.

### I/O ratio

Periodically (every 60s for CONNECTED sessions) checks `outbound / max(inbound, 1)` over the last 24h. If:

- `outbound >= 50` and
- `outbound / inbound > 5`,

the session looks one-way. WAPI doubles the per-session jitter and halves the effective `minuteCap` for the next hour. Restored automatically once ratio drops below 4 or inbound climbs.

This catches the classic "blast list with no replies" spam pattern.

### Ban-state

When wppconnect reports `CONFLICT` (another device claimed the slot) or `BANNED` (number flagged), WAPI:

- Sets status accordingly.
- `pausedUntil = now + 365d`, `pausedReason = "ban_state"`.
- Fires `session.banned` webhook with the reason.
- Refuses all sends with `503 SESSION_PAUSED`.

Recovery requires manual intervention — usually creating a new session with a new number.

### Manual pause / resume

```bash
# pause for 30 min
curl -s -X POST "$BASE/v1/sessions/$SID/pause" \
  -H "Authorization: Bearer $KEY" \
  -d '{"durationMs":1800000,"reason":"manual_cooldown"}'

# clear pause
curl -s -X POST "$BASE/v1/sessions/$SID/resume" -H "Authorization: Bearer $KEY"
```

## Mimicry

Three small humanising tricks on every outbound send (when `mimicryEnabled=true`, default on).

| Trick | What |
|---|---|
| Jitter | ±50% delay on top of any throttle wait. Spread bursts. |
| Typing/recording | TEXT → `composing` 1-3s, AUDIO/PTT → `recording` 1-3s before send. |
| Auto mark-read | Inbound DMs marked read before WAPI replies in the same chat. |

Tune jitter:

```bash
curl -s -X PATCH "$BASE/v1/sessions/$SID/mimicry" \
  -H "Authorization: Bearer $KEY" \
  -d '{"enabled":true,"jitterPct":30}'
```

Disable for low-latency transactional sends (OTPs, alerts) where speed beats stealth — but accept the higher ban risk.

## Recommended profiles

### Fresh number, slow ramp

```json
{
  "minuteCap": 10,
  "hourlyCap": 100,
  "dailyCap": 500,
  "recipientCooldownSec": 60,
  "warmupEnabled": true,
  "mimicryEnabled": true,
  "jitterPct": 50
}
```

### Aged trusted number, transactional

```json
{
  "minuteCap": 30,
  "hourlyCap": 600,
  "dailyCap": 5000,
  "recipientCooldownSec": 15,
  "warmupEnabled": false,
  "mimicryEnabled": true,
  "jitterPct": 20
}
```

### Aged trusted number, marketing

```json
{
  "minuteCap": 20,
  "hourlyCap": 400,
  "dailyCap": 3000,
  "recipientCooldownSec": 45,
  "warmupEnabled": false,
  "mimicryEnabled": true,
  "jitterPct": 50
}
```

## Observability

Every guard event writes a `session.antiban` log line at `info` and emits a webhook. Listen for these in production — they're your early-warning system.

| Webhook | Meaning |
|---|---|
| `session.banned` | CONFLICT or BANNED detected; session paused 1y |
| `session.paused` | Burst-fail or manual pause |
| `session.resumed` | Pause cleared |
| `session.throttled` | I/O ratio guard tightened limits |

Counter exposure on `/v1/sessions/:id/limits` gives the live picture for dashboards.

## What WAPI cannot protect you from

- **Bad number provenance.** A number registered minutes ago, with no contacts, no profile photo, no prior chats — bans no matter what you do.
- **Identical message to thousands.** Templates with no variables are the #1 ban vector. Always personalise (name, city, last interaction).
- **Reports.** A handful of recipients hitting "Report spam" → instant ban.
- **Forbidden content.** Promotional content to people who didn't opt in. WAPI enforces opt-out lists, but you must still get consent first.

Anti-ban buys you time and reduces noise. Sender reputation is built over weeks, not configured in JSON.

## Where to next

- [Campaigns](campaigns.md) — bulk sends with opt-out and idempotency.
- [Operations / Runbooks](../operations/runbooks.md) — what to do when a session pauses.
- [`reference/error-codes.md`](../reference/error-codes.md) — `RATE_LIMITED`, `SESSION_PAUSED`, `OPTED_OUT`.

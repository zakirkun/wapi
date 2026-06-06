# Campaigns

A campaign is a stored bulk-message run. You define a template, attach targets (one row per recipient with optional per-target variables), and start it. WAPI fans out one BullMQ job per pending target, renders the template, checks opt-out, and dispatches through the same anti-ban path as direct sends.

The model is identical to a transactional email service — Mailchimp, SendGrid — but for WhatsApp.

## Anatomy

```
Campaign
├── name, status, scheduledAt, totals
├── Template (optional)              ← reusable, with declared variables
│   └── body: "Hi {{name}}, ..."
├── inlineBody / inlineType          ← used when no template
└── CampaignTarget[]
    ├── toJid
    ├── vars: { name, city, ... }
    └── status: PENDING|SENT|FAILED|SKIPPED|OPTED_OUT
```

Status lifecycle: `DRAFT → SCHEDULED → RUNNING ⇄ PAUSED → COMPLETED | CANCELLED | FAILED`.

## Create a template

Templates live per session. The body uses Mustache (`{{var}}`).

```bash
curl -s -X POST "$BASE/v1/templates" \
  -H "Authorization: Bearer $KEY" \
  -d '{
    "name":"welcome_v1",
    "type":"TEXT",
    "body":"Hi {{name}}, your order #{{order_id}} is on the way.",
    "variables":["name","order_id"]
  }'
```

`variables` is the declared list — campaigns that reference this template must supply every name in every target's `vars`. WAPI rejects sends with missing variables (`TEMPLATE_VARS_MISSING`).

Preview without creating a campaign:

```bash
curl -s -X POST "$BASE/v1/templates/$TID/preview" \
  -H "Authorization: Bearer $KEY" \
  -d '{"vars":{"name":"Ana","order_id":"42"}}'
```

Media templates: pass `type: "IMAGE"` (or `VIDEO`, `AUDIO`, `DOCUMENT`), `mediaRef` (existing FsMediaStore id from a prior `POST /v1/media`), and optional `caption` (Mustache-rendered).

## Create a campaign

```bash
curl -s -X POST "$BASE/v1/campaigns" \
  -H "Authorization: Bearer $KEY" \
  -d '{
    "name":"june-orders",
    "templateId":"'$TID'"
  }'
```

Or inline (skip the template):

```bash
curl -s -X POST "$BASE/v1/campaigns" \
  -H "Authorization: Bearer $KEY" \
  -d '{
    "name":"flash-sale",
    "inlineType":"TEXT",
    "inlineBody":"Hi {{name}}, sale ends tonight at {{cutoff}}."
  }'
```

The campaign is created in `DRAFT`. Add targets next.

## Attach targets

Bulk-add a list:

```bash
curl -s -X POST "$BASE/v1/campaigns/$CID/targets" \
  -H "Authorization: Bearer $KEY" \
  -d '{
    "targets":[
      {"toJid":"5511999999999@c.us","vars":{"name":"Ana","order_id":"42"}},
      {"toJid":"5511888888888@c.us","vars":{"name":"Bruno","order_id":"43"}},
      {"toJid":"5511777777777@c.us","vars":{"name":"Carla","order_id":"44"}}
    ]
  }'
```

Targets are unique per `(campaignId, toJid)`. Re-adding the same JID is a no-op. Add up to 10 000 per request; chunk larger lists.

Drop one:

```bash
curl -s -X DELETE "$BASE/v1/campaigns/$CID/targets/$TGTID" \
  -H "Authorization: Bearer $KEY"
```

## Start

```bash
# start now
curl -s -X POST "$BASE/v1/campaigns/$CID/start" \
  -H "Authorization: Bearer $KEY"

# schedule for later (ISO timestamp)
curl -s -X POST "$BASE/v1/campaigns/$CID/start" \
  -H "Authorization: Bearer $KEY" \
  -d '{"scheduledAt":"2026-06-10T09:00:00Z"}'
```

A starter job enqueues at `scheduledAt` (or immediately) and fans out one job per `PENDING` target into the `wapi-campaigns` queue.

`campaign.started` webhook fires.

## Pause / resume / cancel

```bash
curl -s -X POST "$BASE/v1/campaigns/$CID/pause"  -H "Authorization: Bearer $KEY"
curl -s -X POST "$BASE/v1/campaigns/$CID/resume" -H "Authorization: Bearer $KEY"
curl -s -X POST "$BASE/v1/campaigns/$CID/cancel" -H "Authorization: Bearer $KEY"
```

- **Pause** removes pending jobs from the queue. Already-dispatched jobs may still complete. Target rows untouched.
- **Resume** re-enqueues all `PENDING` targets.
- **Cancel** is terminal: pause + status `CANCELLED`. Cannot resume.

## Per-target dispatch

For each target the worker:

1. Reads `OptOut(sessionId, toJid)`. Match → `status=SKIPPED`, fires `campaign.target.update`.
2. Renders body: `Mustache(template.body || campaign.inlineBody, target.vars)`. Missing var → `status=FAILED` with `errorCode=TEMPLATE_VARS_MISSING`.
3. Calls `MessagingService.send(...)` with `idemKey = "cmp:<campaignId>:<targetId>"` — anti-ban path runs same as direct sends.
4. Success → `status=SENT`, `messageId`, `sentAt`. Fires `campaign.target.update`.
5. Retryable error (timeout, 429 with retry, gateway transient) → BullMQ retries 3× with exponential backoff. Final fail → `status=FAILED`.
6. Permanent error (invalid jid, banned session) → `status=FAILED` immediately.

Because the `idemKey` is stable per target, retries never produce duplicate `Message` rows — the unique index `(sessionId, idemKey)` enforces this.

## Pacing

The worker doesn't add its own throttle — it leans on the per-session anti-ban layer. This means a campaign on a session with `minuteCap=20` sends at most 20/min regardless of how many targets you queue. See [Anti-ban](anti-ban.md) for tuning.

For very large lists, the practical send rate is `min(minuteCap*60, hourlyCap, dailyCap_residual)`. WAPI doesn't reorder or deduplicate within a campaign — targets dispatch roughly FIFO, jittered by mimicry.

## Inspect progress

```bash
# campaign-level totals
curl -s "$BASE/v1/campaigns/$CID" -H "Authorization: Bearer $KEY"

# paginated targets (filter by status)
curl -s "$BASE/v1/campaigns/$CID/targets?status=FAILED&limit=50" \
  -H "Authorization: Bearer $KEY"

# single target
curl -s "$BASE/v1/campaigns/$CID/targets/$TGTID" -H "Authorization: Bearer $KEY"
```

`totals` is recomputed via a small debounced job on every target state change:

```json
{
  "pending": 121,
  "sent": 380,
  "failed": 4,
  "skipped": 12,
  "optedOut": 3,
  "total": 520
}
```

`campaign.completed` fires when `pending = 0`.

## Webhook events

| Event | Payload highlights |
|---|---|
| `campaign.started` | `campaignId`, `total` |
| `campaign.target.update` | `targetId`, `toJid`, `status`, `messageId?`, `errorCode?` |
| `campaign.completed` | `campaignId`, `totals` |

The per-target event fires on every status transition, so volume scales with target count. Filter by event name in your webhook config if you only want the lifecycle markers.

## Patterns

### Send a transactional template to a small list

```bash
# create
CID=$(curl -s -X POST "$BASE/v1/campaigns" -H "Authorization: Bearer $KEY" \
  -d '{"name":"order-shipped","templateId":"'$TID'"}' | jq -r .id)

# attach
curl -s -X POST "$BASE/v1/campaigns/$CID/targets" -H "Authorization: Bearer $KEY" \
  -d @targets.json

# start
curl -s -X POST "$BASE/v1/campaigns/$CID/start" -H "Authorization: Bearer $KEY"
```

### Stream a CSV into targets

```bash
jq -nR 'reduce inputs as $line ([];
  ($line|split(",")) as $f
  | . + [{toJid:($f[0]+"@c.us"), vars:{name:$f[1],order_id:$f[2]}}])' < orders.csv > targets.json
```

### React to per-target failures

Subscribe to `campaign.target.update` and route `status=FAILED` rows back to your CRM with the `errorCode` for retry, manual contact, or removal.

## Common issues

- **All targets `OPTED_OUT`** — your opt-out keyword auto-add is matching too aggressively. Review `/v1/optouts/keywords`.
- **Many `FAILED` with `RATE_LIMITED`** — caps too low for the list size. Raise `minuteCap`/`hourlyCap` or stretch the campaign over more days.
- **Template variables rejected** — declared `variables` mismatch the keys you pass in `target.vars`.
- **Campaign stuck in `RUNNING`** — check `wapi-campaigns` queue depth; if Redis was lost, re-enqueue with `POST /v1/campaigns/$CID/resume`.
- **Targets duplicated in your CRM** — they're not duplicated in WAPI (`idemKey` blocks it). Your CRM lookup is the issue.

## Where to next

- [Anti-ban](anti-ban.md) — pacing, warmup, mimicry.
- [Templates](templates.md) — variable validation, media templates.
- [Opt-outs](opt-outs.md) — keyword auto-add, manual list.
- [Operations / Runbooks](../operations/runbooks.md) — recover a stalled campaign.

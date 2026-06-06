# Opt-outs

A per-session list of JIDs WAPI must not message. The list is enforced on every direct send and every campaign target. WhatsApp's terms require honoring these requests; a healthy opt-out flow protects both your recipients and your sender reputation.

## How a JID lands on the list

Three sources, all merged into the same `OptOut(sessionId, jid)` row:

| Source | When |
|---|---|
| `manual` | You called `POST /v1/optouts` |
| `keyword` | An inbound message body matched a configured keyword |
| `webhook` | Reserved for future external integrations |

Once present, every send to that JID returns `451 OPTED_OUT` (or marks a campaign target `OPTED_OUT` and skips it).

## Manual add / remove

```bash
# add
curl -s -X POST "$BASE/v1/optouts" -H "Authorization: Bearer $KEY" \
  -d '{"jid":"5511999999999@c.us","reason":"customer requested by phone"}'

# remove
curl -s -X DELETE "$BASE/v1/optouts/5511999999999@c.us" \
  -H "Authorization: Bearer $KEY"

# list (paginated)
curl -s "$BASE/v1/optouts?limit=100&source=manual" \
  -H "Authorization: Bearer $KEY"
```

`reason` is free-form text stored alongside the row. Use it for audit trails ("customer requested via phone on 2026-06-05").

## Keyword auto-add

When an inbound text message matches a keyword (case-insensitive, trimmed, exact match on the whole body), WAPI auto-upserts an `OptOut(source="keyword")` and fires `optout.added`.

Defaults seeded on session creation:

```
stop
unsubscribe
cancelar
sair
```

Manage the list:

```bash
# read
curl -s "$BASE/v1/optouts/keywords" -H "Authorization: Bearer $KEY"

# replace the whole list
curl -s -X PUT "$BASE/v1/optouts/keywords" -H "Authorization: Bearer $KEY" \
  -d '{"keywords":["stop","parar","unsubscribe","sair","baja"]}'

# disable a single keyword without removing it
curl -s -X PATCH "$BASE/v1/optouts/keywords/parar" \
  -H "Authorization: Bearer $KEY" \
  -d '{"enabled":false}'
```

The match is **whole body equals keyword** after lowercasing and trimming. "stop" matches; "please stop" does not. This is intentional — it minimises false positives.

To match on substring or regex, listen to `message.received` in your application, run your own logic, and call `POST /v1/optouts` yourself.

## Enforcement

```mermaid
flowchart LR
  Send[POST /v1/messages/text]
  Lookup{OptOut row exists?}
  Send --> Lookup
  Lookup -- yes --> Reject[451 OPTED_OUT]
  Lookup -- no --> Cap[Anti-ban<br>caps + cooldown]
```

Direct sends: `451 OPTED_OUT` returned synchronously. The send is **not** persisted to `Message`.

Campaign targets: status moves to `OPTED_OUT`, `campaign.target.update` fires, no `Message` row created. Counts roll into `totals.optedOut`.

## Self-event

Every list mutation emits a webhook so your CRM can mirror state.

```json
{
  "event": "optout.added",
  "sessionId": "clxxx...",
  "data": {
    "jid": "5511999999999@c.us",
    "source": "keyword",
    "reason": null,
    "matchedKeyword": "stop",
    "ts": "2026-06-05T12:34:56Z"
  }
}
```

`optout.removed` fires on manual delete with `data.jid` only.

## Patterns

### Re-opt-in flow

A removed `OptOut` row is gone for good. If a customer says "yes I want messages again":

1. `DELETE /v1/optouts/<jid>` to remove the block.
2. Record consent in your own system with timestamp + source.
3. Send a confirmation message ("You're subscribed again. Reply STOP to unsubscribe.").

### Mirror to your CRM

Subscribe to `optout.added` and `optout.removed`. On `added`, mark the contact unsubscribed; on `removed`, mark resubscribed. Your CRM becomes the source of truth; WAPI is the enforcement layer.

### Bulk import

If you maintain an opt-out list elsewhere (CSV, suppression file), bulk-add on session bootstrap:

```bash
jq -r '.[] | "5511" + . + "@c.us"' suppressed.json |
while read jid; do
  curl -s -X POST "$BASE/v1/optouts" -H "Authorization: Bearer $KEY" \
    -d "{\"jid\":\"$jid\",\"reason\":\"imported from CRM\"}" >/dev/null
done
```

## Common issues

- **A campaign skipped everyone** — your keyword list is too aggressive, or you imported a stale opt-out file. Inspect a few `OPTED_OUT` targets and trace `source`.
- **Customers say "stop" but stay on the list** — exact-match comparison; "Please stop" doesn't match. Add substring handling in your own webhook handler if you need it.
- **Deleted but still blocked** — a campaign in flight may have already enqueued a target before the deletion. Pause the campaign, delete the opt-out, then resume.

## Where to next

- [Campaigns](campaigns.md) — how `OPTED_OUT` rolls into target totals.
- [Webhooks](webhooks.md) — `optout.added` / `optout.removed` events.
- [`reference/error-codes.md`](../reference/error-codes.md) — `OPTED_OUT` HTTP error.

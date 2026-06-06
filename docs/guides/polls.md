# Polls

WhatsApp polls are interactive messages with multiple options. WAPI persists the poll itself in `Message`, every vote in `PollVote`, and exposes a tally endpoint that aggregates current state.

## Send a poll

```bash
curl -s -X POST "$BASE/v1/messages/poll" \
  -H "Authorization: Bearer $KEY" \
  -d '{
    "to":"5511999999999@c.us",
    "question":"Lunch on Friday?",
    "options":["Pizza","Sushi","Salad","Skip"],
    "selectableCount":1
  }'
```

| Field | Notes |
|---|---|
| `question` | 1-255 chars |
| `options` | 2-12 strings, each 1-100 chars, must be unique |
| `selectableCount` | `1` for single-select; `>=2` for multi-select up to `options.length` |

Response carries `id` and `waId` like any other send. Save `waId` — it's the handle for vote queries.

## Vote events

Each vote arrives as `poll.vote`:

```json
{
  "event": "poll.vote",
  "sessionId": "clxxx...",
  "data": {
    "pollWaId": "true_5511..._<hash>",
    "voterJid": "5511888888888@c.us",
    "selectedIds": ["opt_0"],
    "selectedTexts": ["Pizza"],
    "votedAt": "2026-06-05T12:34:56Z"
  }
}
```

The same voter can change their vote — WAPI upserts `PollVote(sessionId, pollWaId, voterJid)` so only the latest selection is stored. The webhook still fires on every change so you can render live counters.

## Read votes

```bash
# raw votes (paginated by ts desc)
curl -s "$BASE/v1/polls/$POLL_WAID/votes?limit=200" \
  -H "Authorization: Bearer $KEY"
```

Useful when you want a per-voter audit list (who voted what).

## Tally

```bash
curl -s "$BASE/v1/polls/$POLL_WAID/tally" \
  -H "Authorization: Bearer $KEY"
```

Response:

```json
{
  "pollWaId": "true_5511..._<hash>",
  "question": "Lunch on Friday?",
  "totalVoters": 14,
  "options": [
    { "id": "opt_0", "text": "Pizza",  "count": 7,  "voters": ["..."] },
    { "id": "opt_1", "text": "Sushi",  "count": 4,  "voters": ["..."] },
    { "id": "opt_2", "text": "Salad",  "count": 2,  "voters": ["..."] },
    { "id": "opt_3", "text": "Skip",   "count": 1,  "voters": ["..."] }
  ]
}
```

`voters` is the JID list per option, only populated for single-select polls. For multi-select, the same voter can appear under multiple options.

## Lifecycle

A poll is just a `Message` with `type=POLL`. You can't edit options after send — that's a WhatsApp constraint. You can:

- Delete the poll (`DELETE /v1/messages/$WAID`) — voters see it disappear.
- Read the message back at any time (`GET /v1/messages/$WAID`).

A revoked poll keeps its `PollVote` rows in the database for audit, but stops accepting new votes.

## View-once messages

Not the same as polls, but tracked similarly. Outbound view-once messages are flagged with `isViewOnce=true`. WAPI subscribes to the WhatsApp Web event that fires when the recipient taps to view, then sets `Message.viewedAt` and emits `message.viewed`:

```json
{
  "event": "message.viewed",
  "sessionId": "clxxx...",
  "data": {
    "waId": "true_...",
    "viewedBy": "5511999999999@c.us",
    "viewedAt": "2026-06-05T12:34:56Z"
  }
}
```

Inbound view-once: WAPI downloads and persists the media just like any other inbound. The recipient (you) can fetch it freely — WAPI does not enforce the view-once UX server-side.

## Common issues

- **`POLL_INVALID_OPTIONS`** — duplicate option text, fewer than 2, or too long.
- **No `poll.vote` events** — your webhook filter excludes the event. Update with `["*"]` or include `"poll.vote"` explicitly.
- **Tally doesn't add up** — multi-select polls; a single voter contributes to multiple options. `totalVoters` is unique voter count, not the sum of `count` fields.

## Where to next

- [Messaging](messaging.md) — other interactive types (list, buttons).
- [Webhooks](webhooks.md) — `poll.vote` and `message.viewed` payloads.

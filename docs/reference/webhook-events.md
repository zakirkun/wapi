# Webhook events

The full catalog of events WAPI emits, with payload schemas. Both webhook deliveries and WebSocket frames carry the same shape — only the envelope differs.

## Envelope

Webhook (HTTP body):

```json
{
  "event": "message.received",
  "sessionId": "clxxx...",
  "ts": "2026-06-06T12:34:56.789Z",
  "data": { ... }
}
```

WebSocket (`op: "event"` frame):

```json
{
  "op": "event",
  "event": "message.received",
  "data": { ... },
  "ts": "2026-06-06T12:34:56.789Z"
}
```

`data` is identical between the two transports.

## Event index

| Event | Fires when |
|---|---|
| [`session.status`](#sessionstatus) | Status transition |
| [`session.qr`](#sessionqr) | QR refreshed during pairing |
| [`session.paused`](#sessionpaused) | Anti-ban or manual pause |
| [`session.resumed`](#sessionresumed) | Pause cleared |
| [`session.banned`](#sessionbanned) | CONFLICT/BANNED detected |
| [`session.throttled`](#sessionthrottled) | I/O ratio guard tightened limits |
| [`message.received`](#messagereceived) | Inbound message persisted |
| [`message.ack`](#messageack) | Outbound status moves SENT/DELIVERED/READ/PLAYED/FAILED |
| [`message.edited`](#messageedited) | Sender edited a message you can see |
| [`message.revoked`](#messagerevoked) | Sender deleted for everyone |
| [`message.viewed`](#messageviewed) | View-once tapped to view |
| [`message.reaction`](#messagereaction) | Reaction added/changed/removed |
| [`chat.update`](#chatupdate) | Chat metadata changed |
| [`group.participant.update`](#groupparticipantupdate) | Member joined/left/promoted/demoted |
| [`presence.update`](#presenceupdate) | Composing/recording/available |
| [`newsletter.message.received`](#newslettermessagereceived) | Newsletter post arrived |
| [`community.linked`](#communitylinked) | Group linked into community |
| [`community.unlinked`](#communityunlinked) | Group unlinked |
| [`poll.vote`](#pollvote) | Vote received on a poll |
| [`campaign.started`](#campaignstarted) | Campaign moved to RUNNING |
| [`campaign.completed`](#campaigncompleted) | All targets resolved |
| [`campaign.target.update`](#campaigntargetupdate) | Target status moved |
| [`optout.added`](#optoutadded) | JID added to opt-out list |
| [`optout.removed`](#optoutremoved) | JID removed |
| [`media.processed`](#mediaprocessed) | Media pipeline finished a job |
| [`webhook.delivery.failed`](#webhookdeliveryfailed) | Delivery moved to DEAD |

## Schemas

### `session.status`

```json
{
  "status": "CONNECTED",
  "previous": "OPENING",
  "phoneNumber": "+5511999999999",
  "reason": null
}
```

`status`: `DISCONNECTED | PAIRING | OPENING | CONNECTED | CONFLICT | BANNED | RATE_LIMITED`.

### `session.qr`

```json
{
  "base64": "data:image/png;base64,iVBORw0KGgo...",
  "attempts": 1
}
```

Fires every QR refresh (~20s) until paired or session stopped.

### `session.paused`

```json
{
  "reason": "burst_fail",
  "pausedUntil": "2026-06-06T12:39:56.789Z",
  "context": { "fails": 5, "windowMs": 60000 }
}
```

`reason`: `burst_fail | manual_cooldown | ban_state`.

### `session.resumed`

```json
{ "previousReason": "burst_fail" }
```

### `session.banned`

```json
{
  "reason": "BANNED",
  "lastSeenAt": "2026-06-06T12:30:00.000Z"
}
```

`reason`: `CONFLICT | BANNED`. Always followed by a 1y pause.

### `session.throttled`

```json
{
  "ratio": 8.4,
  "outbound24h": 1200,
  "inbound24h": 142,
  "newJitterPct": 100,
  "newMinuteCap": 10
}
```

### `message.received`

```json
{
  "id": "msg_cuid",
  "waId": "true_5511..._<hash>",
  "chatId": "5511999999999@c.us",
  "fromJid": "5511999999999@c.us",
  "toJid": "5511888888888@c.us",
  "direction": "IN",
  "type": "TEXT",
  "body": "hi",
  "quotedWaId": null,
  "mentions": [],
  "isViewOnce": false,
  "isForwarded": false,
  "ts": "2026-06-06T12:34:56.000Z"
}
```

Media types add: `mediaUrl` (signed), `mimetype`, `size`, `sha256`, optional `caption`, optional `thumbnailUrl` (after pipeline finishes).

Location: `latitude`, `longitude`, optional `name`/`address`. Contact: `contacts[]`. Poll: `question`, `options`, `selectableCount`. List: `selectedRowId` when received as a reply.

### `message.ack`

```json
{
  "id": "msg_cuid",
  "waId": "true_5511..._<hash>",
  "status": "READ",
  "previous": "DELIVERED",
  "ts": "2026-06-06T12:34:56.000Z"
}
```

`status`: `PENDING | SENT | DELIVERED | READ | PLAYED | FAILED`.

### `message.edited`

```json
{
  "waId": "true_5511..._<hash>",
  "fromJid": "5511999999999@c.us",
  "previousBody": "old text",
  "newBody": "new text",
  "editedAt": "2026-06-06T12:35:00.000Z"
}
```

### `message.revoked`

```json
{
  "waId": "true_5511..._<hash>",
  "fromJid": "5511999999999@c.us",
  "forEveryone": true,
  "revokedAt": "2026-06-06T12:36:00.000Z"
}
```

### `message.viewed`

```json
{
  "waId": "true_5511..._<hash>",
  "viewedBy": "5511999999999@c.us",
  "viewedAt": "2026-06-06T12:37:00.000Z"
}
```

Only fires for view-once messages.

### `message.reaction`

```json
{
  "waId": "true_5511..._<hash>",
  "fromJid": "5511999999999@c.us",
  "emoji": "👍",
  "previous": null,
  "ts": "2026-06-06T12:38:00.000Z"
}
```

`emoji: ""` means the reaction was removed.

### `chat.update`

```json
{
  "chatId": "5511999999999@c.us",
  "changes": {
    "isArchived": true,
    "isPinned": null,
    "isMuted": null,
    "labels": ["customer", "vip"],
    "unreadCount": 0
  }
}
```

Only the changed keys are present (`null` means cleared).

### `group.participant.update`

```json
{
  "groupJid": "120363025XYZ@g.us",
  "action": "ADD",
  "participants": ["5511999999999@c.us"],
  "byJid": "5511888888888@c.us",
  "ts": "2026-06-06T12:39:00.000Z"
}
```

`action`: `ADD | REMOVE | PROMOTE | DEMOTE`.

### `presence.update`

```json
{
  "jid": "5511999999999@c.us",
  "kind": "composing",
  "since": "2026-06-06T12:40:00.000Z"
}
```

`kind`: `available | unavailable | composing | recording | paused`.

### `newsletter.message.received`

```json
{
  "newsletterJid": "1234567890@newsletter",
  "waId": "...",
  "type": "TEXT",
  "body": "...",
  "ts": "2026-06-06T12:41:00.000Z"
}
```

Same shape as `message.received` minus the `chatId/from/to/direction` triple.

### `community.linked`

```json
{
  "communityJid": "120363025XYZ@g.us",
  "groupJid": "120363026XYZ@g.us",
  "byJid": "5511999999999@c.us",
  "ts": "2026-06-06T12:42:00.000Z"
}
```

### `community.unlinked`

Same shape as `community.linked`.

### `poll.vote`

```json
{
  "pollWaId": "true_..._<hash>",
  "voterJid": "5511888888888@c.us",
  "selectedIds": ["opt_0", "opt_2"],
  "selectedTexts": ["Pizza", "Salad"],
  "votedAt": "2026-06-06T12:43:00.000Z"
}
```

A voter changing their vote produces another event with the new selection.

### `campaign.started`

```json
{
  "campaignId": "cmp_...",
  "name": "june-orders",
  "total": 520,
  "startedAt": "2026-06-06T12:44:00.000Z"
}
```

### `campaign.completed`

```json
{
  "campaignId": "cmp_...",
  "totals": {
    "pending": 0, "sent": 503, "failed": 4, "skipped": 10, "optedOut": 3, "total": 520
  },
  "completedAt": "2026-06-06T13:10:00.000Z"
}
```

### `campaign.target.update`

```json
{
  "campaignId": "cmp_...",
  "targetId": "tgt_...",
  "toJid": "5511999999999@c.us",
  "previous": "PENDING",
  "status": "SENT",
  "messageId": "msg_...",
  "errorCode": null,
  "errorMsg": null,
  "ts": "2026-06-06T12:50:00.000Z"
}
```

Volume: one event per target per state transition. Filter at the webhook config if you only want lifecycle markers.

### `optout.added`

```json
{
  "jid": "5511999999999@c.us",
  "source": "keyword",
  "reason": null,
  "matchedKeyword": "stop",
  "ts": "2026-06-06T12:51:00.000Z"
}
```

`source`: `manual | keyword | webhook`.

### `optout.removed`

```json
{
  "jid": "5511999999999@c.us",
  "ts": "2026-06-06T12:52:00.000Z"
}
```

### `media.processed`

```json
{
  "jobId": "med_...",
  "kind": "TRANSCODE_VIDEO",
  "sourceRef": "med_...",
  "outputRef": "med_...",
  "messageId": "msg_...",
  "durationMs": 4123,
  "status": "DONE",
  "errorMsg": null
}
```

`kind`: `THUMBNAIL | TRANSCODE_AUDIO | TRANSCODE_VIDEO | TRANSCODE_IMAGE`. `status`: `DONE | FAILED`.

### `webhook.delivery.failed`

```json
{
  "webhookId": "whk_...",
  "deliveryId": "del_...",
  "event": "message.received",
  "attempts": 7,
  "lastError": {
    "code": "HTTP_5xx",
    "message": "502 Bad Gateway",
    "status": 502
  },
  "deadAt": "2026-06-06T13:00:00.000Z"
}
```

To avoid loops: a webhook receiving `webhook.delivery.failed` must never emit anything that would re-fire it (no chained webhooks for this event).

## Filter syntax

The `events` array on a registered webhook accepts:

- Exact names — `["message.received","message.ack"]`.
- Wildcards — `["message.*"]` covers every `message.x`.
- Star alone — `["*"]` covers all events.

WebSocket clients use the same syntax via `subscribe` / `unsubscribe`.

## Where to next

- [Webhooks guide](../guides/webhooks.md) — registering, signing, replay.
- [Realtime WebSocket](../guides/realtime-websocket.md) — same payloads over a stream.

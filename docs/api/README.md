# API reference

This page is the human entry point to the WAPI REST surface. The machine-readable, exhaustive source of truth is the OpenAPI 3.1 spec served at:

- `GET /openapi.json` — live, generated from the running server.
- Swagger UI: `GET /docs` — interactive try-it-out.
- Committed copy: `packages/openapi-spec/dist/openapi.json` — used for SDK generation and CI drift check.

If your tooling speaks OpenAPI, use that. The tables below are a flat, browseable index for humans.

## Conventions

- All endpoints are prefixed with `/v1`.
- Bearer auth: `Authorization: Bearer <key>`. Two key types — see [Concepts](../getting-started/concepts.md).
- JSON in, JSON out. `Content-Type: application/json` on requests with bodies.
- Errors follow the [error code](../reference/error-codes.md) shape.
- Pagination: cursor-based via `before` / `after` (most lists) or page-based via `limit` / `offset` for small admin lists.
- `Idempotency-Key` header is honored on every send endpoint; window is 24h.

## Auth scope at a glance

| Resource | Master key | Session key |
|---|---|---|
| `POST /sessions` | ✓ | – |
| `GET /sessions` | ✓ | – |
| `GET /sessions/:id` | ✓ | ✓ (own session only) |
| `DELETE /sessions/:id` | ✓ | – |
| Everything else under a session | – | ✓ |

The session key cannot escalate — it can only operate on the session that issued it.

## Sessions

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/sessions` | Create session, returns `apiKey` (one-time) |
| `GET` | `/sessions` | List sessions (admin) |
| `GET` | `/sessions/:id` | Read session metadata + status |
| `POST` | `/sessions/:id/start` | Launch Chromium, request QR if needed |
| `POST` | `/sessions/:id/stop` | Close Chromium, keep token blob |
| `POST` | `/sessions/:id/pause` | Pause sends for a duration |
| `POST` | `/sessions/:id/resume` | Clear pause |
| `GET` | `/sessions/:id/qr` | PNG of the current QR |
| `GET` | `/sessions/:id/limits` | Anti-ban inspection (caps + usage + pause) |
| `PATCH` | `/sessions/:id/limits` | Tune caps and recipient cooldown |
| `PATCH` | `/sessions/:id/warmup` | Enable/disable, override curve |
| `PATCH` | `/sessions/:id/mimicry` | Toggle mimicry, set jitter |
| `DELETE` | `/sessions/:id` | Delete session + cascade everything |

See [Sessions guide](../guides/sessions.md).

## Messages

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/messages/text` | Send text |
| `POST` | `/messages/media` | Send image/video/audio/ptt/document/sticker |
| `POST` | `/messages/location` | Send location |
| `POST` | `/messages/contact` | Send contact card(s) |
| `POST` | `/messages/list` | Send interactive list |
| `POST` | `/messages/buttons` | Send reply buttons |
| `POST` | `/messages/poll` | Send poll |
| `GET` | `/messages` | List by chatId, type, direction (paginated) |
| `GET` | `/messages/:waId` | Read one |
| `PATCH` | `/messages/:waId` | Edit text body |
| `DELETE` | `/messages/:waId` | Delete (`?forEveryone=true` to revoke) |
| `POST` | `/messages/:waId/react` | React (or remove with `emoji=""`) |
| `GET` | `/messages/:waId/edits` | Edit history |
| `GET` | `/messages/:waId/thumbnail` | Signed URL if pipeline ran |
| `GET` | `/messages/:waId/transcoded` | Signed URL if pipeline ran |

See [Messaging guide](../guides/messaging.md).

## Chats

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/chats` | List (paginated, filters: archived, pinned) |
| `GET` | `/chats/:jid` | Read |
| `POST` | `/chats/:jid/read` | Mark all unread as read |
| `POST` | `/chats/:jid/archive` | Archive / unarchive |
| `POST` | `/chats/:jid/pin` | Pin / unpin |
| `POST` | `/chats/:jid/mute` | Mute for `durationMs` (0 to unmute) |
| `DELETE` | `/chats/:jid` | Clear local chat |

## Groups

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/groups` | Create |
| `GET` | `/groups` | List |
| `GET` | `/groups/:jid` | Read metadata + participants |
| `PATCH` | `/groups/:jid` | Subject, description, settings |
| `POST` | `/groups/:jid/participants` | Add (admin only) |
| `DELETE` | `/groups/:jid/participants/:participantJid` | Remove |
| `POST` | `/groups/:jid/participants/:participantJid/promote` | Promote |
| `POST` | `/groups/:jid/participants/:participantJid/demote` | Demote |
| `POST` | `/groups/:jid/leave` | Leave |
| `GET` | `/groups/:jid/invite` | Get invite link |
| `POST` | `/groups/:jid/invite/revoke` | Revoke + regenerate |

## Profile / labels / status / catalog

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/profile/me` | Read own number profile |
| `PATCH` | `/profile/me` | Update display name, status, picture |
| `GET` | `/labels` | List labels |
| `POST` | `/labels` | Create |
| `PATCH` | `/labels/:id` | Rename / recolor |
| `DELETE` | `/labels/:id` | Delete |
| `POST` | `/labels/:id/assign` | Assign to chat or message |
| `POST` | `/status/text` | Post text status |
| `POST` | `/status/media` | Post media status |
| `GET` | `/status` | List own statuses |
| `DELETE` | `/status/:waId` | Delete status |
| `GET` | `/catalog/me` | Read catalog metadata |
| `GET/POST/PATCH/DELETE` | `/catalog/products[/:id]` | Manage products |

## Templates

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/templates` | Create |
| `GET` | `/templates` | List |
| `GET` | `/templates/:id` | Read |
| `PATCH` | `/templates/:id` | Edit body, variables, mediaRef |
| `DELETE` | `/templates/:id` | Delete (rejected if a campaign uses it) |
| `POST` | `/templates/:id/preview` | Render with sample vars |

See [Templates guide](../guides/templates.md).

## Campaigns

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/campaigns` | Create draft |
| `GET` | `/campaigns` | List (filter by status) |
| `GET` | `/campaigns/:id` | Detail + totals |
| `PATCH` | `/campaigns/:id` | Update (DRAFT only) |
| `POST` | `/campaigns/:id/targets` | Bulk add (max 10k per call) |
| `GET` | `/campaigns/:id/targets` | Paginated, status filter |
| `GET` | `/campaigns/:id/targets/:targetId` | Single target |
| `DELETE` | `/campaigns/:id/targets/:targetId` | Drop target |
| `POST` | `/campaigns/:id/start` | DRAFT → SCHEDULED/RUNNING |
| `POST` | `/campaigns/:id/pause` | RUNNING → PAUSED |
| `POST` | `/campaigns/:id/resume` | PAUSED → RUNNING |
| `POST` | `/campaigns/:id/cancel` | Terminal cancel |

See [Campaigns guide](../guides/campaigns.md).

## Opt-outs

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/optouts` | List (filter by source) |
| `POST` | `/optouts` | Add manual entry |
| `DELETE` | `/optouts/:jid` | Remove |
| `GET` | `/optouts/keywords` | List configured keywords |
| `PUT` | `/optouts/keywords` | Replace whole keyword list |
| `PATCH` | `/optouts/keywords/:keyword` | Toggle enabled |

See [Opt-outs guide](../guides/opt-outs.md).

## Newsletters

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/newsletters` | List |
| `POST` | `/newsletters` | Create (you become owner) |
| `GET` | `/newsletters/:jid` | Read |
| `PATCH` | `/newsletters/:jid` | Update name/description/picture |
| `DELETE` | `/newsletters/:jid` | Delete (owner only) |
| `POST` | `/newsletters/:jid/follow` | Follow |
| `POST` | `/newsletters/:jid/unfollow` | Unfollow |
| `POST` | `/newsletters/:jid/mute` | Mute (durationMs) |
| `POST` | `/newsletters/:jid/messages/text` | Post text (owner) |
| `POST` | `/newsletters/:jid/messages/media` | Post media (owner) |
| `GET` | `/newsletters/:jid/messages` | History |

## Communities

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/communities` | List |
| `POST` | `/communities` | Create |
| `GET` | `/communities/:jid` | Read |
| `POST` | `/communities/:jid/groups` | Link a group |
| `DELETE` | `/communities/:jid/groups/:groupJid` | Unlink |
| `POST` | `/communities/:jid/announcement` | Post to all linked groups |
| `POST` | `/communities/:jid/leave` | Leave |

See [Newsletters & communities guide](../guides/newsletters-communities.md).

## Polls

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/polls/:waId/votes` | Per-voter list |
| `GET` | `/polls/:waId/tally` | Aggregated counts |

See [Polls guide](../guides/polls.md).

## Webhooks

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/webhooks` | Register URL + filter |
| `GET` | `/webhooks` | List |
| `GET` | `/webhooks/:id` | Read |
| `PATCH` | `/webhooks/:id` | Update URL/secret/events |
| `DELETE` | `/webhooks/:id` | Delete |
| `GET` | `/webhooks/:id/deliveries` | List deliveries (filter by status) |
| `POST` | `/webhooks/:id/deliveries/:delId/redeliver` | Replay one |
| `POST` | `/webhooks/:id/redeliver-dead` | Replay all DEAD |

See [Webhooks guide](../guides/webhooks.md).

## Media

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/media` | Upload bytes, returns `mediaRef` (used in template `mediaRef` etc.) |
| `GET` | `/media/:ref` | Stream bytes (must include valid `?exp=&sig=`) |
| `GET` | `/media-jobs/:id` | Read pipeline job state |

## WebSocket

Not REST; covered in [Realtime WebSocket guide](../guides/realtime-websocket.md). Single endpoint:

- `GET /v1/sessions/:id/ws` — HTTP upgrade

## Health

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/healthz` | Liveness — `200 {"ok":true}` |
| `GET` | `/readyz` | Readiness — checks DB and Redis |

These are unauthenticated. Use them for load-balancer probes.

## Where to next

- [`/openapi.json`](http://localhost:3000/openapi.json) for the live spec.
- [SDK guide](../sdk/README.md) for typed access without writing HTTP yourself.
- [Error codes](../reference/error-codes.md) — universal error shape.

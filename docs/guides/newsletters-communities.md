# Newsletters & Communities

WAPI supports the two newer WhatsApp surfaces beyond direct chats and groups: **newsletters** (one-to-many broadcast channels) and **communities** (parent groups that link multiple sub-groups).

Both are first-class in the data model and the REST API.

## Newsletters

A newsletter is a channel followers subscribe to. JIDs end in `@newsletter`. Only the owner can post; followers receive.

### Discover

```bash
# list newsletters this session knows about
curl -s "$BASE/v1/newsletters" -H "Authorization: Bearer $KEY"

# detail
curl -s "$BASE/v1/newsletters/$NJID" -H "Authorization: Bearer $KEY"
```

`Newsletter` rows are populated automatically when you follow / create / receive from one. Fields: `name`, `description`, `pictureUrl`, `inviteCode`, `isOwner`, `followersCount`, `meta`.

### Create / update / delete (owner only)

```bash
# create
curl -s -X POST "$BASE/v1/newsletters" -H "Authorization: Bearer $KEY" \
  -d '{
    "name":"Acme Updates",
    "description":"Weekly product news.",
    "pictureBase64":"<base64 jpg>"
  }'

# rename / re-describe
curl -s -X PATCH "$BASE/v1/newsletters/$NJID" -H "Authorization: Bearer $KEY" \
  -d '{"name":"Acme Releases"}'

# delete (owners only)
curl -s -X DELETE "$BASE/v1/newsletters/$NJID" -H "Authorization: Bearer $KEY"
```

### Follow / unfollow / mute

```bash
curl -s -X POST "$BASE/v1/newsletters/$NJID/follow"   -H "Authorization: Bearer $KEY"
curl -s -X POST "$BASE/v1/newsletters/$NJID/unfollow" -H "Authorization: Bearer $KEY"
curl -s -X POST "$BASE/v1/newsletters/$NJID/mute"     -H "Authorization: Bearer $KEY" \
  -d '{"durationMs":86400000}'
```

Mute takes a duration; pass `0` to unmute.

### Post messages (owner only)

Same shape as direct sends, scoped under the newsletter.

```bash
# text
curl -s -X POST "$BASE/v1/newsletters/$NJID/messages/text" \
  -H "Authorization: Bearer $KEY" \
  -d '{"body":"v2.4 ships today"}'

# media
curl -s -X POST "$BASE/v1/newsletters/$NJID/messages/media" \
  -H "Authorization: Bearer $KEY" \
  -d '{"type":"IMAGE","mimetype":"image/jpeg","caption":"...","base64":"..."}'

# history
curl -s "$BASE/v1/newsletters/$NJID/messages?limit=50" -H "Authorization: Bearer $KEY"
```

### Inbound

Newsletter messages flow as `newsletter.message.received` (separate from `message.received` — different fan-out semantics):

```json
{
  "event": "newsletter.message.received",
  "sessionId": "clxxx...",
  "data": {
    "newsletterJid": "1234567890@newsletter",
    "waId": "...",
    "type": "TEXT",
    "body": "...",
    "ts": "..."
  }
}
```

Reactions count is delivered via `newsletter.reaction.update` (when WhatsApp emits one).

### Anti-ban note

Newsletter posts go through the same per-session caps and warmup as direct sends. A newsletter is one outbound, regardless of follower count — fan-out is server-side at WhatsApp.

## Communities

A community is a parent group that links multiple sub-groups. Community JIDs end in `@g.us` like a normal group, but they have `isCommunity=true` and `linkedGroups`.

### List & inspect

```bash
curl -s "$BASE/v1/communities" -H "Authorization: Bearer $KEY"
curl -s "$BASE/v1/communities/$CJID" -H "Authorization: Bearer $KEY"
```

`Community` rows carry `subject`, `description`, `ownerJid`, `linkedGroups[]`, `meta`. Auto-populated on join/create/receive.

### Create

```bash
curl -s -X POST "$BASE/v1/communities" -H "Authorization: Bearer $KEY" \
  -d '{
    "subject":"Acme Engineering",
    "description":"All engineering channels.",
    "announcementGroupSubject":"Announcements"
  }'
```

WAPI creates the parent and a default announcement-only sub-group, returns both JIDs.

### Link / unlink groups

```bash
# link an existing group as a sub-group
curl -s -X POST "$BASE/v1/communities/$CJID/groups" -H "Authorization: Bearer $KEY" \
  -d '{"groupJid":"120363025XYZ@g.us"}'

# unlink
curl -s -X DELETE "$BASE/v1/communities/$CJID/groups/120363025XYZ@g.us" \
  -H "Authorization: Bearer $KEY"
```

Webhooks: `community.linked`, `community.unlinked`.

### Announcement to all linked groups

The most common community operation: post once, every linked group receives it.

```bash
curl -s -X POST "$BASE/v1/communities/$CJID/announcement" \
  -H "Authorization: Bearer $KEY" \
  -d '{"body":"Maintenance window tonight 22:00 UTC."}'
```

Internally this iterates linked groups and sends one message per group, throttled by the same anti-ban path. Rate cap math counts each as one outbound — a 5-group community equals 5 sends per announcement.

### Leave

```bash
curl -s -X POST "$BASE/v1/communities/$CJID/leave" -H "Authorization: Bearer $KEY"
```

Leaving a community as a non-owner removes you from the parent and all sub-groups. Owners can't leave; transfer ownership first.

### Inbound

Community-level events (linked / unlinked / member updates) fire as `community.*`. Messages inside linked sub-groups still fire as ordinary `message.received` — they're just group messages with `chat.communityJid` set.

## Common issues

- **`NEWSLETTER_NOT_OWNER`** — only the creator can post or edit metadata.
- **Newsletter posts arrive in `RATE_LIMITED`** — caps too low for posting cadence. Bump `minuteCap`/`hourlyCap`.
- **`COMMUNITY_GROUP_ALREADY_LINKED`** — group is already a sub-group of this or another community. Unlink from the other community first.
- **Announcement skipped a group** — that linked group's announcement-only flag is off, or you don't have admin in it. Check `GET /v1/groups/$JID/me`.

## Where to next

- [Messaging](messaging.md) — base shape for sends.
- [Anti-ban](anti-ban.md) — how broadcasts count against caps.
- [`reference/webhook-events.md`](../reference/webhook-events.md) — `newsletter.*` and `community.*` event payloads.

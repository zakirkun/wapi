# Templates

Reusable message bodies with declared variables. Templates live per session and are consumed by campaigns or by ad-hoc previews.

A template is **just a row** — WAPI has no concept of WhatsApp Business "approved templates". You can create, edit, and delete freely.

## Shape

| Field | Type | Notes |
|---|---|---|
| `id` | cuid | Server-generated |
| `name` | string | Unique per session, used as a stable handle |
| `type` | `TEXT \| IMAGE \| VIDEO \| AUDIO \| DOCUMENT` | Determines which gateway send is used |
| `body` | string? | Mustache. Required for TEXT, used as caption for media types |
| `caption` | string? | Mustache. Optional alternative for media types |
| `mediaRef` | string? | FsMediaStore id (`POST /v1/media` to upload first) |
| `mediaMime` | string? | MIME type for media templates |
| `variables` | string[] | Declared placeholder names; campaigns must supply all |
| `meta` | json? | Free-form (e.g., source UI, label) |

## CRUD

```bash
# create
curl -s -X POST "$BASE/v1/templates" -H "Authorization: Bearer $KEY" \
  -d '{
    "name":"welcome_v1",
    "type":"TEXT",
    "body":"Hi {{name}}, welcome to {{brand}}.",
    "variables":["name","brand"]
  }'

# list
curl -s "$BASE/v1/templates?limit=50" -H "Authorization: Bearer $KEY"

# read
curl -s "$BASE/v1/templates/$TID" -H "Authorization: Bearer $KEY"

# update (only DRAFT campaigns will pick the new body)
curl -s -X PATCH "$BASE/v1/templates/$TID" -H "Authorization: Bearer $KEY" \
  -d '{"body":"Hi {{name}}! Welcome to {{brand}}."}'

# delete (rejected if any campaign still references it)
curl -s -X DELETE "$BASE/v1/templates/$TID" -H "Authorization: Bearer $KEY"
```

## Variables

The `variables` array is the canonical list of placeholder names. WAPI rejects:

- Missing variables on the template definition (`body` references `{{x}}` but `variables` omits `"x"`).
- Missing values on a campaign target (target's `vars` omits a declared name).

Both surface as `400 TEMPLATE_VARS_MISSING` with the offending name.

Variable names should be `[a-z_][a-z0-9_]*`. Mustache also accepts dotted paths (`{{order.id}}`) — declare the leaf path verbatim if you use them.

## Mustache features used

WAPI uses Mustache "logic-less" mode. Available constructs:

| Construct | Example | Notes |
|---|---|---|
| Variable | `{{name}}` | HTML-escaped by default |
| Unescaped | `{{{html}}}` | Raw insert |
| Section | `{{#orders}}- {{id}}{{/orders}}` | Iterate array |
| Inverted | `{{^items}}empty{{/items}}` | Render when value is falsy/empty |

No partials, no helpers, no conditionals beyond truthiness. Keep templates dumb — push logic into your application.

## Preview

Render once with a sample value set:

```bash
curl -s -X POST "$BASE/v1/templates/$TID/preview" \
  -H "Authorization: Bearer $KEY" \
  -d '{"vars":{"name":"Ana","brand":"WAPI"}}'
```

Response:

```json
{ "rendered": "Hi Ana, welcome to WAPI." }
```

This is the same code path the campaign worker uses, so what you see is exactly what each target will get.

## Media templates

```bash
# upload media first → returns mediaRef
MID=$(curl -s -X POST "$BASE/v1/media" \
  -H "Authorization: Bearer $KEY" \
  -d "{\"mimetype\":\"image/jpeg\",\"base64\":\"$(base64 -w0 banner.jpg)\"}" \
  | jq -r .ref)

# create the template referring to it
curl -s -X POST "$BASE/v1/templates" -H "Authorization: Bearer $KEY" \
  -d "{
    \"name\":\"flash_banner\",
    \"type\":\"IMAGE\",
    \"mediaRef\":\"$MID\",
    \"mediaMime\":\"image/jpeg\",
    \"caption\":\"Hi {{name}}, our flash sale ends at {{cutoff}}.\",
    \"variables\":[\"name\",\"cutoff\"]
  }"
```

Caption (and only the caption) is Mustache-rendered per target. The media bytes themselves stay constant.

## Per-session uniqueness

`(sessionId, name)` is unique. Use names like `welcome_v1`, `welcome_v2` to version safely — never edit a template body that's running in a campaign unless you want subsequent retries to render the new body.

## Webhook events

Templates don't emit webhooks directly — campaign target dispatch fires `campaign.target.update` carrying the rendered output indirectly via `messageId`.

## Common issues

- **`TEMPLATE_VARS_MISSING`** — declared `variables` and target `vars` keys must match exactly.
- **HTML showing in messages** — you used `{{var}}` for content that contains `<` or `&`. Mustache escapes by default; use `{{{var}}}` only when you trust the source.
- **`CANNOT_DELETE_TEMPLATE_IN_USE`** — a campaign references this template. Cancel or complete the campaign first, then delete.

## Where to next

- [Campaigns](campaigns.md) — run a template against a target list.
- [Messaging](messaging.md) — direct sends without a template.

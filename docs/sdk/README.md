# SDK guide — `@zakirkun/wapi-sdk`

Typed TypeScript client for WAPI. Two layers:

- **Generated typed fetch** — request/response types come from the OpenAPI spec via `openapi-typescript`. Every endpoint is a typed call.
- **Hand-written ergonomic helpers** — short methods for common flows (`sdk.sendText(...)`, `sdk.startSession(...)`, `WapiSocket` for WS).

You can use either layer alone or both together. The helpers call into the typed client under the hood.

## Install

```bash
pnpm add @zakirkun/wapi-sdk
# or
npm i @zakirkun/wapi-sdk
```

Node 20+ or any modern browser. No transitive dependency on `node-fetch` — uses the platform's native `fetch` and `WebSocket`.

## Initialise

```ts
import { WapiClient } from "@zakirkun/wapi-sdk";

const wapi = new WapiClient({
  baseUrl: "https://wapi.your.host",
  apiKey:  process.env.WAPI_KEY!,           // session key for normal use
  // masterApiKey: process.env.WAPI_MASTER!  // only for admin operations
  timeoutMs: 15000,                          // optional, default 30s
  fetch:    globalThis.fetch,                // optional override
});
```

The client uses one fetch impl for everything. Pass a custom one if you need extra cookies, tracing, or a polyfill — anything `fetch`-compatible works.

## Sessions

```ts
// admin
const { id, apiKey } = await wapi.sessions.create({ name: "demo" });
await wapi.sessions.start(id);
const png = await wapi.sessions.qr(id);          // Uint8Array

// session-key client
const me = await wapi.sessions.me();
console.log(me.status);                          // "CONNECTED"
```

## Send a message

```ts
const m = await wapi.messages.text({
  to:   "5511999999999@c.us",
  body: "hi",
});
console.log(m.waId);
```

```ts
import { readFile } from "node:fs/promises";

const bytes = await readFile("./photo.jpg");
await wapi.messages.media({
  to:       "5511999999999@c.us",
  type:     "IMAGE",
  mimetype: "image/jpeg",
  caption:  "trip",
  base64:   bytes.toString("base64"),
});
```

The helpers preserve the wire-level shape; pass `Idempotency-Key` via the `headers` option if you need it:

```ts
await wapi.messages.text({ to, body }, { headers: { "Idempotency-Key": orderId }});
```

## Campaigns

```ts
const t = await wapi.templates.create({
  name: "welcome_v1",
  type: "TEXT",
  body: "Hi {{name}}, welcome.",
  variables: ["name"],
});

const c = await wapi.campaigns.create({ name: "june", templateId: t.id });
await wapi.campaigns.targets(c.id).add({
  targets: [
    { toJid: "5511999999999@c.us", vars: { name: "Ana" } },
    { toJid: "5511888888888@c.us", vars: { name: "Bruno" } },
  ],
});
await wapi.campaigns.start(c.id);
```

`wapi.campaigns.targets(id).add` shows the helper convention: subresources mount as nested factories so the IDE auto-completes. The fully typed call still exists at `wapi.request("POST", "/v1/campaigns/{id}/targets", {...})`.

## Webhooks

```ts
await wapi.webhooks.create({
  url: "https://app.example.com/wapi",
  secret: process.env.WHK_SECRET,
  events: ["message.received", "message.ack"],
});

// inspect a delivery
const d = await wapi.webhooks.delivery("whk_...", "del_...");
if (d.status === "DEAD") await wapi.webhooks.redeliver("whk_...", "del_...");
```

## Realtime — `WapiSocket`

```ts
import { WapiSocket } from "@zakirkun/wapi-sdk";

const sock = new WapiSocket({
  baseUrl: "wss://wapi.your.host",     // ws:// for plain HTTP
  apiKey: process.env.WAPI_KEY!,
  sessionId: "clxxx...",
  events: ["message.received", "message.ack"],   // initial subscribe
  reconnect: true,                                // default true
});

sock.on("message.received", (m) => console.log(m.body));
sock.on("status",           (s) => console.log("conn:", s.status));
sock.on("close",            (e) => console.log("closed:", e.code));

sock.connect();

// later: change filter or close
sock.subscribe(["*"]);
sock.close();
```

`WapiSocket` handles:

- Subprotocol auth (`bearer.<key>, wapi.v1`); falls back to `?token=` if the host doesn't accept the subprotocol.
- 30s ping / 90s timeout.
- Buffer overflow detection — emits a `dropped` event so your UI can warn or refetch.
- Exponential reconnect (1s, 2s, 5s, 15s, 30s capped) on non-1000 close codes.

Browser, Bun, Deno, Node 22+ all use the global `WebSocket`. Node 20 will fall through to the `ws` package at runtime if installed; otherwise the helper throws on `connect()` with a clear message.

## Error handling

Every call throws `WapiError` on non-2xx:

```ts
import { WapiError } from "@zakirkun/wapi-sdk";

try {
  await wapi.messages.text({ to, body });
} catch (e) {
  if (e instanceof WapiError && e.code === "RATE_LIMITED") {
    await sleep(e.details.retryAfterMs);
    // retry with same Idempotency-Key
  } else {
    throw e;
  }
}
```

`WapiError`:

| Field | Type |
|---|---|
| `status` | HTTP status |
| `code` | string (e.g. `"RATE_LIMITED"`) |
| `message` | string |
| `details` | `Record<string, unknown>` |
| `requestId` | string |

Branch on `code`, never on `status` — see [error codes](../reference/error-codes.md).

## Generated types directly

If you want to bypass the helpers and use the raw fetch types:

```ts
import type { paths } from "@zakirkun/wapi-sdk/types";

type SendTextBody = paths["/v1/messages/text"]["post"]["requestBody"]["content"]["application/json"];
type SendTextResp = paths["/v1/messages/text"]["post"]["responses"]["200"]["content"]["application/json"];
```

Useful for type-checking your own service layer against the contract without going through the client.

## Spec drift safety

The committed spec lives at `packages/openapi-spec/dist/openapi.json`. SDK regeneration:

```bash
pnpm --filter @zakirkun/wapi-sdk gen
```

CI fails the build if the live server's spec drifts from this file. So your client types are always in lockstep with the version you import — no surprise mismatches.

## Common patterns

### Persistent worker

```ts
const sock = new WapiSocket({ baseUrl, apiKey, sessionId, events: ["message.received"] });

sock.on("message.received", async (m) => {
  await routeToCRM(m);
});

sock.connect();
process.on("SIGTERM", () => sock.close());
```

### Backfill on reconnect

```ts
sock.on("open", async () => {
  // pull anything we missed since last connect
  const since = await store.getLastSeenTs(sessionId);
  for await (const m of wapi.messages.iterate({ since })) {
    if (!await store.has(m.id)) await store.put(m);
  }
});
```

`wapi.messages.iterate` is a generator helper that pages through the cursor for you.

### Apply Idempotency-Key per business id

```ts
function withIdem(headers: Record<string, string>, key: string) {
  return { ...headers, "Idempotency-Key": key };
}

await wapi.messages.text(
  { to, body },
  { headers: withIdem({}, `order:${orderId}`) }
);
```

## Examples

The repo ships a runnable WS example at `examples/curl/07-ws-listen.mjs`. Curl variants for every flow are at `examples/curl/01-..06-*.sh`. A Bruno collection is at `examples/bruno/`.

## Where to next

- [API reference](../api/README.md) — full endpoint index.
- [Realtime WebSocket](../guides/realtime-websocket.md) — frame protocol.
- [Error codes](../reference/error-codes.md) — what to branch on in catch blocks.

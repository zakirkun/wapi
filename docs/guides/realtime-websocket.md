# Realtime WebSocket

A long-lived, typed event stream for one session. Lower latency than webhooks, no public endpoint required, ideal for dashboards and chat UIs.

One connection per session. The master API key may connect to any session; a session API key may only connect to its own session. Filter at the client with `subscribe` / `unsubscribe`.

## Endpoint

```
ws://<host>/v1/sessions/:sessionId/ws
```

Or `wss://` behind TLS. The HTTP server upgrades the connection on this path.

## Authenticate

WAPI accepts two auth modes. Pick whichever your client supports.

### Subprotocol header (preferred)

```
Sec-WebSocket-Protocol: bearer.<apiKey>, wapi.v1
```

The server replies with `wapi.v1` on success. Browsers accept this via the `WebSocket(url, protocols)` second argument:

```js
const ws = new WebSocket(
  `wss://wapi.example.com/v1/sessions/${sid}/ws`,
  [`bearer.${key}`, "wapi.v1"]
);
```

### Query token (fallback)

```
wss://host/v1/sessions/<sid>/ws?token=<apiKey>
```

Use this only when the client can't set subprotocols (some embedded WS clients). The token leaks into proxy access logs — prefer the subprotocol path.

Wrong / missing key → close `4401`. Wrong session → close `4403`.

## Frame protocol

All frames are JSON. The first frame after a successful upgrade is always `welcome`.

### Server → client

```json
{ "op": "welcome", "sessionId": "clxxx...", "version": "wapi.v1" }
{ "op": "event", "event": "message.received", "data": {...}, "ts": "2026-06-05T12:34:56Z" }
{ "op": "qr",     "data": { "base64": "...", "attempts": 1 } }
{ "op": "status", "data": { "status": "CONNECTED" } }
{ "op": "pong",   "ts": "2026-06-05T12:34:56Z" }
{ "op": "error",  "code": "WS_BUFFER_OVERFLOW", "message": "..." }
```

`event` mirrors the webhook event catalog one-for-one. The `data` field has the same payload shape — your message-handling code can be shared.

### Client → server

```json
{ "op": "subscribe",   "events": ["message.received", "message.ack"] }
{ "op": "unsubscribe", "events": ["presence.update"] }
{ "op": "ping" }
```

By default a fresh connection receives **all** events for the session. Tighten with `subscribe` (replaces the filter) or relax/reduce with `unsubscribe`. `subscribe` to `["*"]` resets to "everything".

Invalid op → close `4400` with one `error` frame first.

## Heartbeat

Send a `ping` JSON frame (or a WebSocket-level ping frame) every 30 seconds. If 90 seconds pass without any frame from your side, the server closes with `4408`.

The server also sends WS-level pings periodically and treats any frame from you as liveness — a steady event stream is enough.

## Backpressure

Each connection has a 256-message outbound buffer. When events arrive faster than your reader drains:

1. Non-critical events (`presence.update`, `chat.update`) are dropped first — silently.
2. If the buffer still overflows on a `message.*` event, the server closes `4413` with code `WS_BUFFER_OVERFLOW`. Reconnect and use the REST history endpoint to backfill anything you missed.

In practice you should drain on every frame and never block in the handler.

## Close codes

| Code | Meaning |
|---|---|
| `1000` | Normal close |
| `4400` | Bad frame |
| `4401` | Missing/invalid auth |
| `4403` | Wrong session for this key |
| `4408` | Heartbeat timeout |
| `4413` | Buffer overflow on critical event |
| `4500` | Server error |

Always reconnect with backoff on anything other than `1000`. A small jitter (1s, 2s, 5s, 15s, 30s capped) avoids reconnect stampedes.

## Browser example

```js
const url = new URL(`/v1/sessions/${sid}/ws`, location.origin);
url.protocol = url.protocol.replace("http", "ws");

const ws = new WebSocket(url, [`bearer.${key}`, "wapi.v1"]);

ws.addEventListener("open", () => {
  ws.send(JSON.stringify({ op: "subscribe", events: ["message.received", "message.ack"] }));
  setInterval(() => ws.readyState === 1 && ws.send(JSON.stringify({ op: "ping" })), 30_000);
});

ws.addEventListener("message", e => {
  const f = JSON.parse(e.data);
  if (f.op === "event" && f.event === "message.received") render(f.data);
});

ws.addEventListener("close", e => {
  console.warn("ws closed", e.code, e.reason);
  // schedule reconnect with backoff
});
```

## Node example

```js
import WebSocket from "ws";

const ws = new WebSocket(
  `ws://localhost:3000/v1/sessions/${SID}/ws`,
  [`bearer.${KEY}`, "wapi.v1"]
);

ws.on("open", () => ws.send(JSON.stringify({ op: "subscribe", events: ["*"] })));
ws.on("message", buf => console.log(JSON.parse(buf.toString())));
ws.on("close", (c, r) => console.log("close", c, r.toString()));
```

A working version sits at `examples/curl/07-ws-listen.mjs`.

## SDK

```ts
import { WapiSocket } from "@zakirkun/wapi-sdk";

const sock = new WapiSocket({ baseUrl, apiKey, sessionId });
sock.on("message.received", m => console.log(m.body));
sock.on("status", s => console.log(s.status));
sock.connect();
```

`WapiSocket` handles auth, subprotocol selection, heartbeat, and reconnect with backoff. See [SDK guide](../sdk/README.md).

## Webhook vs WebSocket — when to use which

| Need | Use |
|---|---|
| Long-running async backend | Webhook |
| Public endpoint not allowed | WebSocket |
| Strict at-least-once with replay/DLQ | Webhook |
| Low-latency UI updates | WebSocket |
| Multiple consumers per session | Webhook (each gets a copy) or one WS per consumer |

You can run both — they pull from the same event bus.

## Common issues

- **Closes immediately with 4401** — bad token or wrong subprotocol format. The bearer prefix is exactly `bearer.` (with a dot).
- **No frames after `welcome`** — you forgot to `subscribe`, or subscribed to a too-narrow filter. Try `["*"]` to confirm.
- **Random `4408`** — proxy or load balancer is killing idle connections faster than 90s. Lower your client ping interval.
- **`4413` on busy chats** — your handler is slow. Move processing off the WS thread.

## Where to next

- [Webhooks](webhooks.md) — async server-to-server delivery with retries.
- [`reference/webhook-events.md`](../reference/webhook-events.md) — payload schemas (shared with WS).
- [SDK guide](../sdk/README.md) — `WapiSocket` helper.

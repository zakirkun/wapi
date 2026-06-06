# @zakirkun/wapi-sdk

TypeScript SDK for [WAPI](https://github.com/zakirkun/wapi) — a self-hostable, multi-session WhatsApp API server.

```bash
npm i @zakirkun/wapi-sdk
# or
pnpm add @zakirkun/wapi-sdk
```

Node 20+ or any modern browser. Uses native `fetch` and `WebSocket`.

## Quick start

```ts
import { WapiClient, WapiSocket } from "@zakirkun/wapi-sdk";

const wapi = new WapiClient({
  baseUrl: "http://localhost:3000",
  apiKey: process.env.WAPI_KEY!,
});

await wapi.request("POST", "/v1/messages/text", {
  body: { to: "5511999999999@c.us", body: "hello" },
});

const ws = new WapiSocket({
  baseUrl: "ws://localhost:3000",
  sessionId: "clxxx...",
  apiKey: process.env.WAPI_KEY!,
});

ws.on((evt) => {
  if (evt.event === "message.received") console.log(evt.data.body);
});

ws.open();
```

## What's included

- **`WapiClient`** — typed `fetch` wrapper with bearer auth, JSON handling, and `WapiError` class for non-2xx responses.
- **`WapiSocket`** — WebSocket helper with subprotocol auth, ping/pong heartbeat, exponential reconnect, typed event listeners.
- **Generated types** — request/response types from the OpenAPI spec, available at `@zakirkun/wapi-sdk/types`.

## Error handling

Every non-2xx response throws `WapiError`:

```ts
import { WapiError } from "@zakirkun/wapi-sdk";

try {
  await wapi.request("POST", "/v1/messages/text", { body });
} catch (e) {
  if (e instanceof WapiError && e.code === "RATE_LIMITED") {
    // retry with same Idempotency-Key after e.details.retryAfterMs
  }
}
```

Branch on `e.code`, never on `e.status`. Full code list: [WAPI error codes](https://github.com/zakirkun/wapi/blob/main/docs/reference/error-codes.md).

## Documentation

Full SDK guide and API reference: [docs/sdk/README.md](https://github.com/zakirkun/wapi/blob/main/docs/sdk/README.md).

## License

MIT. See [LICENSE](./LICENSE).

## Links

- Repo: <https://github.com/zakirkun/wapi>
- Issues: <https://github.com/zakirkun/wapi/issues>
- Server docs: <https://github.com/zakirkun/wapi/tree/main/docs>

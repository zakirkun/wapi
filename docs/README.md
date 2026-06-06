# WAPI Documentation

WAPI is a self-hostable, multi-session WhatsApp API server. It wraps WhatsApp Web (via [`@wppconnect-team/wppconnect`](https://github.com/wppconnect-team/wppconnect)) behind a clean REST API, outbound webhooks, and a WebSocket realtime stream. You run it on your own infrastructure and own every byte of data.

Source: [github.com/zakirkun/wapi](https://github.com/zakirkun/wapi). File issues and PRs there.

This site documents every feature, every endpoint, every operational concern. If something is unclear, [open an issue](https://github.com/zakirkun/wapi/issues).

## Quick navigation

| If you want to... | Start here |
|---|---|
| Run WAPI in five minutes | [Quickstart — Docker](getting-started/quickstart-docker.md) |
| Run WAPI without Docker | [Quickstart — Bare metal](getting-started/quickstart-bare-metal.md) |
| Understand the system | [Concepts](getting-started/concepts.md) · [Architecture](architecture/overview.md) |
| Build against the API | [API reference](api/README.md) · [SDK guide](sdk/README.md) |
| Send your first message | [Messaging guide](guides/messaging.md) |
| Receive realtime events | [Webhooks](guides/webhooks.md) · [WebSocket](guides/realtime-websocket.md) |
| Send bulk campaigns safely | [Campaigns](guides/campaigns.md) · [Anti-ban](guides/anti-ban.md) |
| Run WAPI in production | [Deployment](operations/deployment.md) · [Monitoring](operations/monitoring.md) · [Runbooks](operations/runbooks.md) |
| Contribute code | [Contributing](contributing/README.md) |

## Documentation map

```
docs/
├── getting-started/      Install, first session, mental model
├── guides/               Task-oriented how-tos per feature
├── api/                  REST endpoint reference (generated)
├── sdk/                  TypeScript SDK guide
├── operations/           Deployment, ops, monitoring, scaling
├── architecture/         How the system is built
├── contributing/         Dev setup, test, release
└── reference/            Error codes, env vars, webhook events, changelog
```

## What WAPI is — and is not

WAPI **is**:
- A self-hosted, multi-session WhatsApp Web automation server.
- A REST + WebSocket API for sending and receiving messages, managing chats and groups, running campaigns, and tracking polls.
- A media pipeline (transcode, thumbnail) backed by ffmpeg + sharp.
- A campaign engine with templates, opt-out lists, and target-level retry.
- An anti-ban layer with rate caps, session warmup, mimicry, and burst-fail guards.

WAPI **is not**:
- The official WhatsApp Business API. Use [Meta Business Platform](https://business.whatsapp.com/) for that.
- A free pass to ignore WhatsApp's Terms of Service. Bulk messaging without consent will get accounts banned regardless of how careful you are.
- A multi-tenant SaaS. It is single-tenant by design. Build tenancy on top if you need it.

## License & disclaimer

WAPI uses unofficial WhatsApp Web automation. WhatsApp does not endorse this approach. Read [`reference/legal.md`](reference/legal.md) before deploying to production.

---

Last updated: 2026-06-06.

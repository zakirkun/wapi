# Ports & adapters

WAPI uses ports-and-adapters (hexagonal). Every external dependency — Prisma, Redis, wppconnect, the filesystem, BullMQ, ffmpeg — sits behind an interface in `core/ports/`. Services depend on the interfaces, never the concrete adapters.

This page lists every port, its responsibilities, and its current adapter.

## Why this layout

- **Replaceability.** Swap fs media for S3 by writing one adapter. Swap wppconnect for Baileys with one new gateway. Tests double a port without booting Postgres.
- **Single direction of dependency.** `services/` knows about `core/ports/`. `infra/` implements ports. No reverse imports.
- **Explicit seams.** A function signature is a contract. New code finds its home by which port it talks to.

```mermaid
flowchart LR
  H[http/]
  S[services/]
  P[core/ports/]
  I[infra/]
  H --> S
  S --> P
  I --> P
  C[container.ts] --> S
  C --> I
```

## Ports

### Repositories — `core/ports/repos.ts`

One interface per Prisma model. Methods are intent-revealing (`byApiKey`, `setPause`), not CRUD-shaped.

| Port | Adapter | Notes |
|---|---|---|
| `ISessionRepo` | `infra/repos/session.repo.ts` | Most-touched repo. Owns status, limits, warmup, mimicry, pause. |
| `IMessageRepo` | `infra/repos/message.repo.ts` | `(sessionId, idemKey)` unique index lives here. |
| `IChatRepo` | `infra/repos/chat.repo.ts` | |
| `IContactRepo` | `infra/repos/contact.repo.ts` | |
| `IGroupRepo` | `infra/repos/group.repo.ts` | |
| `IWebhookRepo` | `infra/repos/webhook.repo.ts` | |
| `IWebhookDeliveryRepo` | `infra/repos/webhook-delivery.repo.ts` | DLQ + replay. |
| `ICampaignRepo` | `infra/repos/campaign.repo.ts` | |
| `ICampaignTargetRepo` | `infra/repos/campaign-target.repo.ts` | |
| `ITemplateRepo` | `infra/repos/template.repo.ts` | |
| `IOptOutRepo` | `infra/repos/optout.repo.ts` | |
| `IOptOutKeywordRepo` | `infra/repos/optout-keyword.repo.ts` | |
| `INewsletterRepo` | `infra/repos/newsletter.repo.ts` | |
| `ICommunityRepo` | `infra/repos/community.repo.ts` | |
| `IMessageEditRepo` | `infra/repos/message-edit.repo.ts` | Append-only edit history. |
| `IPollVoteRepo` | `infra/repos/poll-vote.repo.ts` | |
| `IMediaJobRepo` | `infra/repos/media-job.repo.ts` | |

Repos return domain DTOs, not Prisma rows. The `toRow` / `toDomain` helpers in each file shield services from Prisma's nullable JSON shape.

### `IWppGateway` — `core/ports/wpp-gateway.ts`

The seam between WAPI and WhatsApp Web.

```ts
export interface IWppGateway {
  start(sessionId: string): Promise<void>;
  stop(sessionId: string): Promise<void>;
  status(sessionId: string): Promise<SessionStatus>;
  qr(sessionId: string): Promise<{ base64: string; attempts: number } | null>;

  sendText(sessionId: string, to: string, body: string, opts?: SendOpts): Promise<{ waId: string }>;
  sendMedia(sessionId: string, to: string, m: MediaPayload, opts?: SendOpts): Promise<{ waId: string }>;
  sendLocation(...): Promise<{ waId: string }>;
  sendList(...): Promise<{ waId: string }>;
  sendButtons(...): Promise<{ waId: string }>;
  sendPoll(...): Promise<{ waId: string }>;
  sendContact(...): Promise<{ waId: string }>;
  edit(sessionId: string, waId: string, body: string): Promise<void>;
  revoke(sessionId: string, waId: string, forEveryone: boolean): Promise<void>;
  react(sessionId: string, waId: string, emoji: string): Promise<void>;
  markRead(sessionId: string, chatJid: string): Promise<void>;
  presence(sessionId: string, chatJid: string, kind: PresenceKind, ms: number): Promise<void>;

  // newsletter / community
  newsletterCreate(...): Promise<...>;
  newsletterFollow(...): Promise<void>;
  newsletterPostText(...): Promise<{ waId: string }>;
  // ...

  on<E extends keyof GatewayEvents>(event: E, fn: (data: GatewayEvents[E]) => void): void;
}
```

**Adapter:** `infra/wpp/gateway.ts` (`WppConnectGateway`). Owns a `SessionManager` that keeps Chromium instances per session id, maps wppconnect's loose event surface to the strict `GatewayEvents` union, and writes the auth blob through `PgTokenStore`.

`GatewayEvents` is the contract for inbound facts:

```ts
type GatewayEvents = {
  "session.status": { sessionId: string; status: SessionStatus; reason?: string };
  "session.qr": { sessionId: string; base64: string; attempts: number };
  "message.received": InboundMessage;
  "message.ack": MessageAck;
  "message.edited": MessageEditEvent;
  "message.revoked": MessageRevokeEvent;
  "message.viewed": MessageViewedEvent;
  "presence.update": PresenceEvent;
  "chat.update": ChatUpdateEvent;
  "group.participant.update": GroupParticipantEvent;
  "newsletter.message.received": NewsletterMessageEvent;
  "community.linked": CommunityLinkEvent;
  "community.unlinked": CommunityLinkEvent;
  "poll.vote": PollVoteEvent;
};
```

Tests use a `FakeWppGateway` that resolves promises with stub `waId`s and exposes a `.emit()` method to simulate inbound events.

### `IMediaStore` — `core/ports/media-store.ts`

```ts
export interface IMediaStore {
  put(sessionId: string, bytes: Buffer, mime: string, ext?: string): Promise<MediaRef>;
  get(ref: string): Promise<{ stream: NodeJS.ReadableStream; mime: string; size: number; sha256: string } | null>;
  signedUrl(ref: string, ttlSec: number): string;
  verifyUrl(ref: string, query: Record<string, string>): boolean;
  delete(ref: string): Promise<void>;
}
```

**Adapter:** `infra/media/fs-media-store.ts`. Writes to `MEDIA_DIR/<sessionId>/<yyyy>/<mm>/<uuid>.<ext>`, sidecar `.meta` JSON for hash + mime + size. Signed URLs use `MEDIA_SIGNING_KEY` over `ref|exp` HMAC-SHA256.

Swappable: an `S3MediaStore` would implement the same interface. None ships in v2 — local fs is the production target.

### `IRateLimiter` — `core/ports/rate-limiter.ts`

```ts
export interface IRateLimiter {
  acquire(sessionId: string, jid: string, opts?: RateOpts): Promise<RateCheckResult>;
  inspect(sessionId: string): Promise<RateInspection>;
  reset(sessionId: string): Promise<void>;
}

type RateCheckResult =
  | { allowed: true; usage: { minute: number; hour: number; day: number } }
  | { allowed: false; bucket: "minute" | "hour" | "day" | "cooldown"; waitMs: number };
```

**Adapter:** `infra/antiban/redis-rate-limiter.ts`. Redis sorted sets per session and bucket. Cooldown via `PX` TTL on `wapi:rl:cd:<sid>:<jid>`. The `acquire` call is what `MessagingService` checks before every send.

### `IMediaPipelineQueue` — `core/ports/media-pipeline-queue.ts`

```ts
export interface IMediaPipelineQueue {
  enqueue(job: MediaJobInput): Promise<{ jobId: string }>;
  enqueueAndAwait(job: MediaJobInput, timeoutMs: number): Promise<MediaJobOutput | null>;
}
```

**Adapter:** `infra/queue/media-queue.ts`. BullMQ producer for `wapi-media`. The `enqueueAndAwait` variant is used by outbound `?transcode=1` — it uses BullMQ's job event channel to resolve when the worker finishes (or returns null on timeout).

### `IWebhookQueue` — `core/ports/webhook-queue.ts`

```ts
export interface IWebhookQueue {
  enqueueDelivery(d: WebhookDeliveryInput): Promise<void>;
  redeliver(deliveryId: string): Promise<void>;
  redeliverDead(webhookId: string): Promise<{ count: number }>;
}
```

**Adapter:** `infra/queue/webhook-queue.ts`. BullMQ for `wapi-webhooks` with retry curve `[0, 1m, 5m, 30m, 2h, 12h, 24h]` and `WebhookDelivery` row mirroring queue state.

### `IWsServer` — `core/ports/ws-server.ts`

```ts
export interface IWsServer {
  upgrade(c: HonoContext, sessionId: string, apiKey: string): Promise<Response>;
  broadcast(sessionId: string, frame: WsServerFrame): void;
  closeAll(): Promise<void>;
}
```

**Adapter:** `infra/ws/ws-server.ts`. Subscribes to the domain event bus; for every event, finds the connection set for that session and fans out subject to per-conn `subscribe`/`unsubscribe` filters.

Tests double this with an in-memory `FakeWsServer` that records broadcasts.

### `IDomainEventBus` — `core/ports/event-bus.ts`

```ts
export interface IDomainEventBus {
  publish<E extends keyof DomainEvents>(event: E, data: DomainEvents[E]): void;
  on<E extends keyof DomainEvents>(event: E, fn: (data: DomainEvents[E]) => void): void;
}
```

**Adapter:** `infra/eventbus/event-bus.ts`. Plain Node `EventEmitter` wrapped behind a typed surface. In-process only — fanout to other instances is via webhooks/WS, not the bus.

### `ICampaignDispatcher` — `core/ports/campaign-dispatcher.ts`

```ts
export interface ICampaignDispatcher {
  enqueueStarter(campaignId: string, runAt?: Date): Promise<void>;
  fanOut(campaignId: string): Promise<void>;
  cancelPending(campaignId: string): Promise<{ count: number }>;
}
```

**Adapter:** `infra/queue/campaign-queue.ts` (`BullCampaignDispatcher`). Holds the starter and per-target queues. Resolves a circular dep with `CampaignService` via the `lateBindings` holder pattern in `container.ts`.

## Adapter wiring

`container.ts` is the only file that imports both `services/` and `infra/`. Pseudocode:

```ts
export function buildContainer(env: Env): Container {
  const prisma = new PrismaClient(...);
  const redis = new Redis(env.REDIS_URL);
  const antibanRedis = new Redis(env.REDIS_URL); // separate connection

  const sessionRepo: ISessionRepo = new PrismaSessionRepo(prisma);
  // ... every other repo

  const mediaStore: IMediaStore = new FsMediaStore(env);
  const rateLimiter: IRateLimiter = new RedisRateLimiter(antibanRedis);
  const warmup = new WarmupService();
  const mimicry = new MimicryService();
  const guard = new GuardService({ sessionRepo, ... });

  const gateway: IWppGateway = new WppConnectGateway({ ... });
  const eventBus: IDomainEventBus = new NodeEventBus();
  const wsServer: IWsServer = new HonoWsServer({ eventBus });

  const webhookQueue: IWebhookQueue = new BullWebhookQueue(redis);
  const mediaQueue: IMediaPipelineQueue = new BullMediaQueue(redis);

  const lateBindings: { campaignService?: CampaignService } = {};
  const campaignDispatcher: ICampaignDispatcher =
    new BullCampaignDispatcher(redis, () => lateBindings.campaignService!);

  const messagingService = new MessagingService({
    sessionRepo, messageRepo, gateway,
    rateLimiter, warmup, mimicry, guard,
    eventBus,
  });

  const campaignService = new CampaignService({
    campaignRepo, targetRepo, templateRepo, optoutRepo,
    messagingService, dispatcher: campaignDispatcher,
    eventBus,
  });
  lateBindings.campaignService = campaignService;

  // ...
  return { messagingService, campaignService, ... };
}
```

Every dependency is explicit. No singleton globals, no service-locator lookups.

## Doubling ports in tests

Unit tests never boot Postgres or wppconnect. They wire fakes:

```ts
const sessionRepo: ISessionRepo = makeFakeSessionRepo([{ id: "s1", ... }]);
const gateway: IWppGateway = makeFakeGateway();
const rateLimiter: IRateLimiter = makeFakeRateLimiter({ alwaysAllow: true });

const svc = new MessagingService({ sessionRepo, gateway, rateLimiter, ... });

await svc.send("s1", { to: "...@c.us", body: "hi" });
expect(gateway.calls.sendText).toHaveLength(1);
```

The fakes are tiny — typically `Map`-backed. They live in `tests/unit/_fakes/`.

## Where to next

- [Code map](code-map.md) — file-by-file tour.
- [Message flow](message-flow.md) — how the ports cooperate during a send.
- [Anti-ban flow](anti-ban-flow.md) — `IRateLimiter` + warmup + guard sequencing.

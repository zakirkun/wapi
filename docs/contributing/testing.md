# Testing

How tests are organised, how to run them, and what to write when you add code.

## Test layout

```
packages/server/tests/
├── unit/                # one service or one adapter; deps are doubles
│   ├── _fakes/          # in-memory fakes for ports
│   ├── messaging.service.test.ts
│   ├── campaign.service.test.ts
│   ├── ...
├── integration/         # postgres + redis via testcontainers
│   ├── campaigns-flow.test.ts
│   ├── ws-end-to-end.test.ts
│   ├── openapi-drift.test.ts
└── e2e/                 # gated by RUN_E2E=1; real or fake gateway
    └── smoke.test.ts
```

The same Vitest binary runs all three tiers; only the matchers and setup differ.

## Tiers explained

### Unit

- Fastest. Runs in milliseconds.
- No Postgres, no Redis, no Chromium.
- Services wire fakes from `tests/unit/_fakes/`.
- One file per service/adapter under test.
- Most of the suite lives here.

### Integration

- Boots Postgres and Redis with `testcontainers-node`.
- Tests cross-component flows: a campaign run touching the queue + DB, a webhook delivery flowing through retries, an OpenAPI registry build.
- Slower (a few seconds per test).
- Each test file has its own container set; cleanup runs in `afterAll`.

### E2E

- Gated by `RUN_E2E=1`. Off by default.
- Hits a real `WppConnectGateway` (or a stand-in via `E2E_FAKE_GATEWAY=1`).
- Requires a paired session and a peer phone for full coverage.
- Used as the smoke before a release tag.

## Running tests

```bash
# unit tier (default)
pnpm test

# only one file
pnpm test packages/server/tests/unit/messaging.service.test.ts

# integration (containers up + tests + cleanup)
pnpm test:integration

# e2e — needs a paired session in .env.test
RUN_E2E=1 pnpm test:e2e

# all tiers in CI shape
pnpm test:ci
```

`pnpm test` watches by default in dev. Add `--run` for a one-shot pass.

## Coverage

```bash
pnpm test --coverage
```

Coverage reports land in `packages/server/coverage/`. The thresholds are set per-package in `vitest.config.ts`. We aim for 80%+ on `services/` and 70%+ on `infra/`. The `http/` and `core/` layers are covered indirectly via service tests — direct coverage isn't enforced.

## Writing a unit test

The pattern: instantiate the service with fakes, call the method, assert on the resulting state and on the calls the fakes recorded.

```ts
import { describe, it, expect, beforeEach } from "vitest";
import { MessagingService } from "../../src/services/messaging.service";
import {
  makeFakeSessionRepo,
  makeFakeMessageRepo,
  makeFakeGateway,
  makeFakeRateLimiter,
  makeFakeWarmup,
  makeFakeMimicry,
  makeFakeGuard,
  makeFakeEventBus,
} from "./_fakes";

describe("MessagingService.send", () => {
  let svc: MessagingService;
  let gateway: ReturnType<typeof makeFakeGateway>;
  let bus:     ReturnType<typeof makeFakeEventBus>;

  beforeEach(() => {
    gateway = makeFakeGateway();
    bus     = makeFakeEventBus();
    svc = new MessagingService({
      sessionRepo: makeFakeSessionRepo([{ id: "s1", status: "CONNECTED" }]),
      messageRepo: makeFakeMessageRepo(),
      rateLimiter: makeFakeRateLimiter({ alwaysAllow: true }),
      warmup:      makeFakeWarmup(),
      mimicry:     makeFakeMimicry(),
      guard:       makeFakeGuard(),
      gateway,
      eventBus:    bus,
    });
  });

  it("dispatches text and emits message.sent", async () => {
    const m = await svc.sendText("s1", { to: "x@c.us", body: "hi" });
    expect(m.status).toBe("SENT");
    expect(gateway.calls.sendText).toHaveLength(1);
    expect(bus.events).toContainEqual(
      expect.objectContaining({ event: "message.sent" })
    );
  });

  it("returns existing row on duplicate idem-key", async () => {
    const a = await svc.sendText("s1", { to: "x@c.us", body: "hi", idemKey: "k1" });
    const b = await svc.sendText("s1", { to: "x@c.us", body: "hi", idemKey: "k1" });
    expect(b.id).toBe(a.id);
    expect(gateway.calls.sendText).toHaveLength(1);
  });
});
```

Rules:

- Arrange-act-assert per test. One behavior per test.
- Use `expect.objectContaining` for partial matches; don't over-specify.
- Don't mock what you can fake. A `Map`-backed fake is more honest than a `vi.fn()` chain.

## Writing an integration test

```ts
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { buildContainer } from "../../src/container";

let pg: StartedPostgreSqlContainer;
let redis: StartedTestContainer;
let app: ReturnType<typeof buildContainer>;

beforeAll(async () => {
  pg = await new PostgreSqlContainer("postgres:16-alpine").start();
  redis = await new GenericContainer("redis:7-alpine").withExposedPorts(6379).start();

  process.env.DATABASE_URL = pg.getConnectionUri();
  process.env.REDIS_URL    = `redis://${redis.getHost()}:${redis.getMappedPort(6379)}`;
  process.env.MASTER_API_KEY    = "x".repeat(40);
  process.env.MEDIA_SIGNING_KEY = "y".repeat(40);

  // run migrations
  // ...

  app = buildContainer(env);
});

afterAll(async () => {
  await app.shutdown();
  await pg.stop();
  await redis.stop();
});

describe("campaigns end-to-end", () => {
  it("opt-out keyword skips a target mid-run", async () => {
    // create session, template, campaign, targets
    // start campaign
    // simulate inbound 'stop' from target #2
    // wait for completion
    // assert target #2 OPTED_OUT, others SENT
  });
});
```

Boot once per file with `beforeAll`. Cleanup in `afterAll`. Use a unique session name per test if multiple tests share the file to avoid accidental cross-talk.

## Writing an E2E test

```ts
import { describe, it } from "vitest";
const RUN = process.env.RUN_E2E === "1";

describe.runIf(RUN)("e2e smoke", () => {
  it("sends and receives", async () => {
    // assumes .env.test has SID + KEY for a pre-paired session
    // ...
  });
});
```

Don't try to pair a session in CI — QR scanning is a human step. Hand-pair once, save the token blob in a sealed Postgres dump used by the E2E runner.

## OpenAPI drift test

```ts
it("spec matches committed file", async () => {
  const live = buildOpenApi();              // walks every route's register()
  const committed = JSON.parse(
    await fs.readFile("packages/openapi-spec/dist/openapi.json", "utf8"),
  );
  expect(live).toEqual(committed);
});
```

This test is what catches "I added a route but forgot to commit the new spec". Always re-run `pnpm spec && pnpm sdk:gen` after route changes.

## What to test

| Code touch | Tier | Add a test? |
|---|---|---|
| New service method | unit | yes |
| New port impl | unit + integration | yes (both) |
| New HTTP route | integration | yes |
| New webhook event | unit | yes (event bus fan-out) |
| Anti-ban tweak | unit | yes |
| Bug fix | unit (regression) | yes — fail first, then fix |
| Doc-only change | none | no |
| Refactor with no behavior change | existing tests should pass | no new ones unless coverage drops |

Bug fixes without a test fail review. The test is what makes the fix permanent.

## Test data conventions

- Phone JIDs in tests: `5511999999999@c.us` (Brazil) or `1555000xxxx@c.us` (US placeholder).
- Group JIDs: `120363025XYZ@g.us`.
- Newsletter JIDs: `1234567890@newsletter`.
- Cuid IDs in fixtures: `clxxx...` placeholders are fine, real cuids preferred.
- Times: ISO 8601, UTC. Avoid `new Date()` inside assertions — fix dates with `vi.setSystemTime`.

## Flake hygiene

- Never test on `Date.now()` deltas without `vi.setSystemTime`.
- Never sleep for "the queue to drain" — wait on the queue's `drained` event or the DB row state.
- Random ports for testcontainers; let the container choose.
- Clean Postgres between integration files via `TRUNCATE ... CASCADE` rather than dropping the schema.

A flaky test gets one chance to be fixed, then it gets quarantined under `tests/quarantine/` and tracked as a bug. Flaky tests are worse than missing tests.

## Where to next

- [Code style](code-style.md) — the conventions tests inherit.
- [Code map](../architecture/code-map.md) — where to put new code.
- [Release](release.md) — what tests gate a tag.

# Code style

The conventions WAPI follows. Most are enforced by `tsc`, ESLint, and Prettier. The rest is taste — but consistent taste matters.

## TypeScript

- **Strict mode on.** `strict: true`, `noImplicitAny`, `noImplicitOverride`, `noUncheckedIndexedAccess`. Don't disable per-file.
- **ESM only.** All packages are `"type": "module"`. Use `import`, no `require`.
- **No `any`.** Use `unknown` and narrow. `any` requires a `// eslint-disable` line and a comment justifying it.
- **Prefer `interface` for object shapes, `type` for unions / aliases.**
- **No barrel files.** Except `package/src/index.ts` for public exports. Internal imports go to the file directly.
- **No default exports.** Named exports only. Easier to grep, easier to refactor.
- **Path imports.** Use the workspace TS path alias `@wapi/server/...` for cross-package, relative paths within a package.

## Naming

| Kind | Style | Example |
|---|---|---|
| File | `kebab-case.ts` | `messaging.service.ts` |
| Class | `PascalCase` | `MessagingService` |
| Interface | `IPascalCase` for ports | `IWppGateway`, `ISessionRepo` |
| Type alias | `PascalCase` | `RateCheckResult` |
| Function / variable | `camelCase` | `sendText`, `effectiveCap` |
| Constant | `UPPER_SNAKE_CASE` for module-level immutable | `DEFAULT_CURVE`, `BURST_FAIL_WINDOW_MS` |
| Enum | `PascalCase` member, `UPPER_SNAKE_CASE` value | `SessionStatus.CONNECTED` |

The `I` prefix on ports is a deliberate exception to "no Hungarian" — it makes the seam between `services/` and `infra/` legible. Don't use it elsewhere.

## File layout

Per source file:

```ts
// 1. imports — sorted: node builtins, packages, workspace, relative
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ISessionRepo } from "../core/ports/repos.js";
import { renderMustache } from "./_mustache.js";

// 2. local types / constants
const DEFAULT_TIMEOUT_MS = 30_000;
type SendOpts = { idemKey?: string; failFastOnCap?: boolean };

// 3. main export
export class CampaignService {
  // ...
}

// 4. small helpers used only here
function pickFirstPending(targets: CampaignTarget[]): CampaignTarget | null {
  // ...
}
```

Keep helpers local to one file. Promote to a sibling file (or `_helpers.ts`) only when a second consumer appears.

## Functions and classes

- **Prefer pure functions** when state isn't required. Services are classes because they hold injected deps; helpers shouldn't be.
- **Function bodies under ~50 lines.** Past that, extract.
- **Argument count: max 3 positional, then options object.**
- **Return shapes: explicit, never `any`.** Prefer discriminated unions over loose objects.
- **No `Promise<void>` for "fire and forget" — return the promise and let callers decide.** Floating promises are linted.

## Error handling

- **Throw, don't return tuples.** All errors are `WapiError` subclasses with stable `code` strings.
- **Add new error codes in `core/errors.ts`** and document in [`reference/error-codes.md`](../reference/error-codes.md).
- **HTTP middleware maps codes → status.** Don't catch in routes just to re-throw a different code.
- **Never swallow.** No empty `catch` blocks; either rethrow or log + emit a domain event.

```ts
// bad
try { await foo(); } catch {}

// good
try { await foo(); }
catch (err) {
  logger.warn({ err, sessionId }, "foo failed; continuing");
  bus.publish("foo.failed", { sessionId, reason: errToReason(err) });
}
```

## Async / await

- Always `await`. No `.then()` chains.
- Top-level `await` is fine in entrypoints (`main.ts`, worker files).
- `Promise.all` for parallel independent work.
- `Promise.allSettled` when partial failure is acceptable; never silently swallow rejections.
- Don't fire-and-forget inside services — return the promise so the caller controls lifecycle.

## Imports

- **One import line per source.** No `import * as x` unless the source actually exports a namespace.
- **Type-only imports** use `import type`. ESBuild and tsc both prefer it; keeps emitted JS clean.
- **No deep imports across package boundaries.** From `@zakirkun/wapi-sdk` you import `@zakirkun/wapi-sdk`, not internal subpaths.

## Logging

- **`logger` is a parameter, not a global.** Pass it to constructors; child loggers per request via middleware.
- **Structured logging.** Use object form: `logger.info({ sessionId, status }, "session connected")`. Don't string-interpolate.
- **Levels:**
  - `info` — happy path of a notable event (request done, session connected, campaign started).
  - `warn` — degraded but recovered (retry, anti-ban tightened, failed delivery scheduled for retry).
  - `error` — request handler exception, gateway crash, DB/Redis disconnect.
  - `debug` — verbose paths off in prod.
  - `trace` — internal ports' inputs/outputs; only for development.
- **Never log secrets.** API keys, signing keys, OAuth tokens, body of `MEDIA_SIGNING_KEY` are scrubbed via the pino redaction list.

## Comments

- **Why, not what.** The code says what; comments say why.
- **TODO format:** `// TODO(zaki, 2026-09-01): drop after migration X`. Owner + date + intent. No bare `TODO`.
- **JSDoc** only for public APIs (exported functions, ports). Internal functions don't need it.
- **Don't comment-out code.** Delete it. Git remembers.

## Tests

See [testing.md](testing.md). The shape of tests follows the same style as production code — same naming, same imports, same error handling.

## Prisma

- **Don't import `PrismaClient` outside `infra/repos/`.** Services depend on `I*Repo` ports.
- **Use Prisma's `select` to constrain reads.** Never `findMany()` without a select on hot paths.
- **Transactions wrap any multi-write operation.** Prisma `$transaction([...])` for parallel-safe writes; `$transaction(async (tx) => {})` for sequential.
- **Cuid IDs always.** No UUIDs except for delivery ids (which are uuid v4 by convention).

## Zod

- **One schema per resource.** Reuse via `.pick`, `.omit`, `.extend` instead of duplicating fields.
- **Body schemas in `http/schemas/`.** Never inline a schema in a route.
- **Coerce at the edge, not deep.** `z.coerce.number()` on query params, never on internal types.
- **OpenAPI metadata** lives next to the schema: `.openapi("Foo", { description: "..." })`. Keeps the spec generation single-source.

## Public API stability

- **Don't break `/v1/*` paths or shapes.** Major version is the only place to remove fields.
- **Add fields freely; remove only at major.**
- **Webhook payloads are public API.** Same rules.

## Lint / format

```bash
pnpm lint       # eslint
pnpm fmt        # prettier --write
pnpm typecheck  # tsc --noEmit
```

CI fails on any of the above. Fix locally before pushing.

## Pre-commit (optional)

Most contributors set up a hook:

```bash
# .git/hooks/pre-commit
#!/bin/sh
pnpm lint && pnpm typecheck
```

Or use `lefthook` / `husky` if you prefer something declarative.

## When the rules are wrong

These are conventions, not commandments. If a rule is genuinely wrong for a specific case, break it and leave a comment explaining why. Don't sneak. Don't apologise.

## Where to next

- [dev-setup.md](dev-setup.md) — get the lint/format toolchain running.
- [testing.md](testing.md) — same conventions, applied to tests.
- [Code map](../architecture/code-map.md) — where new files live.

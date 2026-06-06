# Contributing

Thanks for considering a contribution to WAPI. This page is the index — pick the section you need.

| If you want to... | Read |
|---|---|
| Set up a local dev environment | [dev-setup.md](dev-setup.md) |
| Run unit / integration / E2E tests | [testing.md](testing.md) |
| Cut a release | [release.md](release.md) |
| Match the project's coding conventions | [code-style.md](code-style.md) |

## What we accept

- **Bug fixes.** Always welcome. Include a regression test.
- **Documentation.** Equally welcome. Quality docs are how WAPI stays useful.
- **New features.** Open an issue first to discuss scope. WAPI tries to stay focused — see [What WAPI is — and is not](../README.md#what-wapi-is--and-is-not).
- **Adapter swaps.** New `IMediaStore` (S3, R2, Azure Blob), new gateway (Baileys), new queue (RabbitMQ). The ports are designed for this.

## What we don't accept

- Code that violates WhatsApp's terms more than the baseline already does — mass-enrollment, phishing, surveillance, spoofing.
- Hard dependencies on closed-source services.
- Architectural rewrites without a discussion issue first.

## Workflow

1. Open an issue describing the change. Skip for trivial typos.
2. Fork, branch from `main`.
3. Make the change. Keep PRs scoped — one feature or one fix per PR.
4. Add or update tests.
5. `pnpm typecheck && pnpm test && pnpm spec` must all pass locally.
6. Open a PR with a clear description: what changed, why, what's tested.
7. Address review.
8. Maintainer merges with squash + a message that follows [Conventional Commits](https://www.conventionalcommits.org/).

## Commit messages

```
feat(messaging): add transcode flag on outbound media
fix(antiban): clamp warmup curve below configured dailyCap
docs(operations): expand runbook for session BANNED
chore(deps): bump prisma to 5.22
```

`feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `perf`. Subject < 72 chars, imperative mood.

## Code review expectations

- Comments are blocking by default. Resolve them or push back with reasoning.
- Approval is from a maintainer. We don't auto-merge.
- CI must be green. `pnpm spec` drift is the most common failure — re-run `pnpm sdk:gen` and commit the updated spec.

## Project conventions

- TypeScript strict, ESM only.
- No barrel files except in package roots.
- Prefer pure functions over class methods when state isn't needed.
- Services depend on ports (`core/ports/`), never on adapters (`infra/`).
- Errors throw `WapiError` subclasses with stable `code` strings.

See [code-style.md](code-style.md) for the full style guide.

## Getting help

- File an issue at [github.com/zakirkun/wapi/issues](https://github.com/zakirkun/wapi/issues).
- Ask architectural questions in the issue tracker, not by email — others benefit from the answer.

## Where to next

- [dev-setup.md](dev-setup.md) — get the repo running locally.
- [Architecture / overview](../architecture/overview.md) — the mental model before you write code.

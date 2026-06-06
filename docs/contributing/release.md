# Release

How releases are cut, versioned, and tagged.

## Versioning

WAPI follows [SemVer](https://semver.org/):

| Bump | Triggered by |
|---|---|
| **Major** | Breaking REST/WS contract change, removed env vars, schema migration that needs more than `prisma migrate deploy` |
| **Minor** | New endpoint, new event, new env var with safe default, new optional request field |
| **Patch** | Bug fix, doc fix, dependency bump with no behavior change |

The version lives in two places:

- `packages/server/package.json` — the server image tag
- `packages/sdk/package.json` — the SDK package version

These move together for major and minor; patches may diverge if only one package changed.

## Branches and tags

- `main` — always green. Every merge runs CI to completion.
- Release tag format: `vX.Y.Z` for both server and SDK when bumped together; `sdk-vX.Y.Z` if only the SDK shipped.
- No long-lived release branches. Hotfixes branch off `main`, ship, and merge back.

## Pre-release checklist

Before cutting a tag, the maintainer:

1. **CI green on `main`.** Lint, typecheck, unit, integration, OpenAPI drift — all pass.
2. **Run E2E.** With a paired test session and a peer phone:
   ```bash
   RUN_E2E=1 pnpm test:e2e
   ```
3. **Smoke the Docker image.** Build, boot the compose stack, pair a session, send and receive one message:
   ```bash
   docker compose up -d --build
   curl -s http://localhost:3000/healthz
   # ...full smoke per quickstart
   ```
4. **Smoke the bare-metal launcher.** Same flow with `./scripts/run-bare.sh`.
5. **Review the changelog.** [`reference/changelog.md`](../reference/changelog.md) is up to date with everything since the last tag. Use `git log v<prev>..main --oneline` as the starting point; rewrite into Added/Changed/Fixed/Removed buckets.
6. **Verify spec.** `pnpm spec && pnpm sdk:gen && git diff --exit-code packages/openapi-spec/dist/openapi.json` — clean.
7. **Bump versions.** Edit both `package.json` files. Match the major and minor; patch may differ.
8. **Commit:** `chore(release): vX.Y.Z`.

## Tag and publish

```bash
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin main --tags
```

The tag triggers GitHub Actions to:

- Build and push the Docker image to `ghcr.io/zakirkun/wapi:X.Y.Z` and `:latest`.
- Build the SDK and (if configured) publish to npm under `@zakirkun/wapi-sdk`.
- Build the OpenAPI spec artifact.
- Create a GitHub release with the changelog section auto-extracted.

If the SDK shipped alone, push `sdk-vX.Y.Z` instead — the workflow only triggers the SDK publish path.

## Hotfix flow

Bug found in a released version that can't wait for the next minor:

```bash
git checkout vX.Y.Z
git checkout -b hotfix/<short-name>
# fix + add a regression test
git commit -am "fix(<scope>): <message>"
git push -u origin hotfix/<short-name>
# open PR back to main
```

Once merged to `main`, tag the patch (`vX.Y.(Z+1)`). No separate release branch.

If users are pinned to an older minor and need the fix backported, cherry-pick onto a `release/X.Y` branch and tag a backport (`vX.Y.(Z+1)` on that branch). This is rare — only do it for breaking-the-world fixes (security, data loss).

## Release notes

The GitHub release body is the changelog section, verbatim. Don't add marketing copy. The audience is operators reading what changed; they want the buckets, not adjectives.

For breaking changes, lead with an **Upgrade notes** section. Example:

```
## Upgrade notes

This release renames `GET /v1/optouts/keywords/:kw` to `PATCH /v1/optouts/keywords/:kw` for consistency.
Update SDK clients to >= vX.Y.Z; the typed client emits the new path.
No data migration required.
```

## Schema migrations in releases

- **Additive migrations only outside major.** New columns with defaults, new tables, new indexes — fine in minor/patch.
- **Destructive migrations** (drop column, rename, change type) wait for the next major.
- A two-major migration window for every removal. We deprecate in version `N`, document the deprecation, remove in `N+2`.

A migration that needs more than `prisma migrate deploy` (data backfill, downtime) requires a release note with the **manual steps** to take before/after the deploy.

## Cadence

There's no fixed cadence. Releases ship when:

- A bucket of changes has accumulated and CI is green.
- A bug fix needs to land for users.
- A security issue requires a patch.

In practice this works out to one minor every few weeks during active development, with patches as needed.

## Yanking a release

If a release ships with a critical bug:

1. Open a hotfix branch off the bad tag.
2. Fix and tag the patch.
3. Mark the bad release with a "Do not use" note in its GitHub release body. Don't delete the tag — that breaks anyone who pinned to it.
4. Update the changelog with both the bug and the fix.

Don't yank for cosmetic issues. Save it for "this version corrupts data" or "this version has a remote-exploitable bug".

## Where to next

- [dev-setup.md](dev-setup.md) — running CI checks locally before tag.
- [Changelog](../reference/changelog.md) — what release notes look like.

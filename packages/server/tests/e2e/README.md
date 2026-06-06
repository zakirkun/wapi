# Smoke / e2e tests

These are gated. Run them only against a scratch WhatsApp number.

```bash
RUN_E2E=1 pnpm vitest run tests/e2e
```

They are intentionally not part of the default `pnpm test` run because they
spin up real Chromium and require an interactive QR scan.

Suggested manual flow lives in `docs/superpowers/specs/...wapi-core-design.md` (verification section).

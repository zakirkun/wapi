# wapi

WhatsApp unofficial API core. TypeScript + Hono + Prisma + wppconnect.

See `.claude/plans/luminous-munching-snail.md` for full design.

## Quick start (dev)

```bash
docker compose up -d postgres redis
cp .env.example .env
pnpm install
pnpm prisma:migrate
pnpm dev
```

OpenAPI docs: http://localhost:3000/docs

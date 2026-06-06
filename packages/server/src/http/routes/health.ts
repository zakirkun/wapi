import { Hono } from 'hono';
import { getPrisma } from '../../infra/db/prisma.js';

export interface HealthDeps {
  ready: () => Promise<boolean>;
}

export function healthRouter(deps: HealthDeps): Hono {
  const r = new Hono();

  r.get('/healthz', (c) => c.json({ ok: true }));

  r.get('/readyz', async (c) => {
    try {
      await getPrisma().$queryRaw`SELECT 1`;
    } catch {
      return c.json({ ok: false, db: false }, 503);
    }
    const ok = await deps.ready();
    return c.json({ ok, db: true }, ok ? 200 : 503);
  });

  return r;
}

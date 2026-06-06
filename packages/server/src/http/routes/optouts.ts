import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { JidSchema } from '../schemas/common.js';
import { getServices, resolveSessionId } from '../context.js';

const AddBody = z.object({ jid: JidSchema, reason: z.string().max(500).optional() });
const KeywordsBody = z.object({
  items: z.array(z.object({ keyword: z.string().min(1).max(64), enabled: z.boolean() })),
});

export function optoutsRouter(): Hono {
  const r = new Hono();

  r.get('/', async (c) => {
    const sessionId = resolveSessionId(c);
    return c.json({ items: await getServices(c).optout.list(sessionId) });
  });

  r.post('/', zValidator('json', AddBody), async (c) => {
    const sessionId = resolveSessionId(c);
    const body = c.req.valid('json');
    const row = await getServices(c).optout.add(sessionId, body.jid, body.reason ?? null, 'manual');
    return c.json(row, 201);
  });

  r.delete('/:jid', async (c) => {
    const sessionId = resolveSessionId(c);
    await getServices(c).optout.remove(sessionId, c.req.param('jid')!);
    return c.json({ ok: true });
  });

  r.get('/keywords', async (c) => {
    const sessionId = resolveSessionId(c);
    return c.json({ items: await getServices(c).optout.listKeywords(sessionId) });
  });

  r.put('/keywords', zValidator('json', KeywordsBody), async (c) => {
    const sessionId = resolveSessionId(c);
    await getServices(c).optout.setKeywords(sessionId, c.req.valid('json').items);
    return c.json({ ok: true });
  });

  return r;
}

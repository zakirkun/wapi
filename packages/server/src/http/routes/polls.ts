import { Hono } from 'hono';
import { getServices, resolveSessionId } from '../context.js';

export function pollsRouter(): Hono {
  const r = new Hono();
  r.get('/:waId/votes', async (c) => {
    const sessionId = resolveSessionId(c);
    return c.json({
      items: await getServices(c).pollVote.list(sessionId, c.req.param('waId')!),
    });
  });
  r.get('/:waId/tally', async (c) => {
    const sessionId = resolveSessionId(c);
    return c.json(await getServices(c).pollVote.tally(sessionId, c.req.param('waId')!));
  });
  return r;
}

import { Hono } from 'hono';
import { getServices } from '../context.js';

export function mediaJobsRouter(): Hono {
  const r = new Hono();
  r.get('/:id', async (c) => {
    const item = await getServices(c).mediaJob.findById(c.req.param('id')!);
    if (!item) return c.json({ error: { code: 'NOT_FOUND', message: 'media job not found' } }, 404);
    return c.json(item);
  });
  return r;
}

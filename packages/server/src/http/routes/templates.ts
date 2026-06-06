import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { getServices, resolveSessionId } from '../context.js';

const TYPES = ['TEXT', 'IMAGE', 'VIDEO', 'DOCUMENT', 'LIST', 'BUTTONS'] as const;

const CreateBody = z.object({
  name: z.string().min(1).max(80),
  type: z.enum(TYPES),
  body: z.string().max(4096).optional(),
  caption: z.string().max(1024).optional(),
  mediaRef: z.string().optional(),
  mediaMime: z.string().optional(),
  variables: z.array(z.string()).optional(),
  meta: z.record(z.unknown()).optional(),
});

const UpdateBody = z.object({
  name: z.string().min(1).max(80).optional(),
  type: z.enum(TYPES).optional(),
  body: z.string().max(4096).nullable().optional(),
  caption: z.string().max(1024).nullable().optional(),
  mediaRef: z.string().nullable().optional(),
  mediaMime: z.string().nullable().optional(),
  variables: z.array(z.string()).optional(),
  meta: z.record(z.unknown()).nullable().optional(),
});

const PreviewBody = z.object({ vars: z.record(z.unknown()) });

export function templatesRouter(): Hono {
  const r = new Hono();

  r.get('/', async (c) => {
    const sessionId = resolveSessionId(c);
    return c.json({ items: await getServices(c).template.list(sessionId) });
  });

  r.post('/', zValidator('json', CreateBody), async (c) => {
    const sessionId = resolveSessionId(c);
    const body = c.req.valid('json');
    const created = await getServices(c).template.create({ sessionId, ...body });
    return c.json(created, 201);
  });

  r.get('/:id', async (c) => c.json(await getServices(c).template.get(c.req.param('id')!)));

  r.patch('/:id', zValidator('json', UpdateBody), async (c) => {
    const updated = await getServices(c).template.update(c.req.param('id')!, c.req.valid('json'));
    return c.json(updated);
  });

  r.delete('/:id', async (c) => {
    await getServices(c).template.delete(c.req.param('id')!);
    return c.json({ ok: true });
  });

  r.post('/:id/preview', zValidator('json', PreviewBody), async (c) => {
    const tpl = await getServices(c).template.get(c.req.param('id')!);
    const rendered = getServices(c).template.preview(tpl, c.req.valid('json').vars);
    return c.json({ rendered });
  });

  return r;
}

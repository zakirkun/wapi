import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { JidSchema } from '../schemas/common.js';
import { getServices, resolveSessionId } from '../context.js';

const CreateBody = z.object({
  name: z.string().min(1).max(60),
  color: z.number().int().optional(),
});
const AssignBody = z.object({
  chatJid: JidSchema,
  add: z.boolean(),
});

export function labelsRouter(): Hono {
  const r = new Hono();

  r.get('/', async (c) => {
    const id = resolveSessionId(c);
    const items = c.req.query('sync') === '1'
      ? await getServices(c).label.sync(id)
      : await getServices(c).label.list(id);
    return c.json({ items });
  });

  r.post('/', zValidator('json', CreateBody), async (c) => {
    const id = resolveSessionId(c);
    const { name, color } = c.req.valid('json');
    return c.json(await getServices(c).label.create(id, name, color), 201);
  });

  r.delete('/:waLabelId', async (c) => {
    const id = resolveSessionId(c);
    await getServices(c).label.delete(id, c.req.param('waLabelId')!);
    return c.json({ ok: true });
  });

  r.post('/:waLabelId/assign', zValidator('json', AssignBody), async (c) => {
    const id = resolveSessionId(c);
    await getServices(c).label.assign(id, {
      labelId: c.req.param('waLabelId')!,
      ...c.req.valid('json'),
    });
    return c.json({ ok: true });
  });

  return r;
}

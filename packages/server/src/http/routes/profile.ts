import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { JidSchema } from '../schemas/common.js';
import { getServices, resolveSessionId } from '../context.js';

const SetBody = z.object({
  name: z.string().min(1).max(64).optional(),
  status: z.string().max(139).optional(),
  pictureBase64: z.string().optional(),
});
const PresenceBody = z.object({
  to: JidSchema,
  state: z.enum(['available', 'unavailable', 'composing', 'recording', 'paused']),
});

export function profileRouter(): Hono {
  const r = new Hono();

  r.get('/', async (c) => {
    const id = resolveSessionId(c);
    return c.json(await getServices(c).profile.get(id));
  });

  r.post('/', zValidator('json', SetBody), async (c) => {
    const id = resolveSessionId(c);
    const body = c.req.valid('json');
    const pictureBytes = body.pictureBase64
      ? Buffer.from(body.pictureBase64.replace(/^data:[^;]+;base64,/, ''), 'base64')
      : undefined;
    await getServices(c).profile.set(id, {
      name: body.name,
      status: body.status,
      pictureBytes,
    });
    return c.json({ ok: true });
  });

  r.post('/presence', zValidator('json', PresenceBody), async (c) => {
    const id = resolveSessionId(c);
    await getServices(c).profile.setPresence(id, c.req.valid('json'));
    return c.json({ ok: true });
  });

  return r;
}

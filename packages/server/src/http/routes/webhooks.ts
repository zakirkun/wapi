import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { getServices, resolveSessionId } from '../context.js';

const KNOWN_EVENTS = [
  'message.received',
  'message.ack',
  'message.revoke',
  'message.edit',
  'message.reaction',
  'chat.update',
  'presence.update',
  'group.participants_changed',
  'group.update',
  'call.incoming',
  'session.status',
  'session.warning',
  'order.payment_status',
  'status.sync',
] as const;

const CreateBody = z.object({
  url: z.string().url(),
  events: z.array(z.enum(KNOWN_EVENTS)).min(1),
  secret: z.string().min(8).optional(),
});
const UpdateBody = z.object({
  url: z.string().url().optional(),
  events: z.array(z.enum(KNOWN_EVENTS)).min(1).optional(),
  status: z.enum(['ACTIVE', 'PAUSED']).optional(),
});

export function webhooksRouter(): Hono {
  const r = new Hono();

  r.post('/', zValidator('json', CreateBody), async (c) => {
    const id = resolveSessionId(c);
    const w = await getServices(c).webhook.create(id, c.req.valid('json'));
    return c.json(w, 201);
  });

  r.get('/', async (c) => {
    const id = resolveSessionId(c);
    return c.json({ items: await getServices(c).webhook.list(id) });
  });

  r.patch('/:id', zValidator('json', UpdateBody), async (c) => {
    const sessionId = resolveSessionId(c);
    await getServices(c).webhook.update(sessionId, c.req.param('id')!, c.req.valid('json'));
    return c.json({ ok: true });
  });

  r.delete('/:id', async (c) => {
    const sessionId = resolveSessionId(c);
    await getServices(c).webhook.delete(sessionId, c.req.param('id')!);
    return c.json({ ok: true });
  });

  r.get('/:id/deliveries', async (c) => {
    const sessionId = resolveSessionId(c);
    const limit = Math.min(Number(c.req.query('limit') ?? 50), 200);
    return c.json({
      items: await getServices(c).webhook.listDeliveries(sessionId, c.req.param('id')!, limit),
    });
  });

  return r;
}

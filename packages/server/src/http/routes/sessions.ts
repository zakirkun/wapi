import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { AppError } from '../../core/errors.js';
import { requireMaster } from '../middleware/auth.js';
import { getServices, resolveSessionId } from '../context.js';

const CreateBody = z.object({ name: z.string().min(1).max(64) });
const ThrottleBody = z.object({ throttleMs: z.number().int().min(0).max(60_000) });

export function sessionsRouter(): Hono {
  const r = new Hono();

  r.post('/', requireMaster(), zValidator('json', CreateBody), async (c) => {
    const { name } = c.req.valid('json');
    const result = await getServices(c).session.create(name);
    return c.json(result, 201);
  });

  r.get('/', requireMaster(), async (c) => {
    const list = await getServices(c).session.list();
    return c.json({ items: list });
  });

  r.get('/:id', async (c) => {
    const id = resolveSessionId(c, c.req.param('id'));
    const s = await getServices(c).session.get(id);
    return c.json(s);
  });

  r.post('/:id/start', async (c) => {
    const id = resolveSessionId(c, c.req.param('id'));
    await getServices(c).session.start(id);
    return c.json({ ok: true });
  });

  r.post('/:id/logout', async (c) => {
    const id = resolveSessionId(c, c.req.param('id'));
    await getServices(c).session.stop(id);
    return c.json({ ok: true });
  });

  r.delete('/:id', requireMaster(), async (c) => {
    const id = c.req.param('id');
    if (!id) throw AppError.validation('id required');
    await getServices(c).session.destroy(id);
    return c.json({ ok: true });
  });

  r.get('/:id/qr', async (c) => {
    const id = resolveSessionId(c, c.req.param('id'));
    const qr = getServices(c).session.getQr(id);
    if (!qr) throw AppError.notFound('no QR available; session is not in PAIRING');
    const buf = Buffer.from(qr.base64, 'base64');
    c.header('content-type', 'image/png');
    c.header('cache-control', 'no-store');
    c.header('x-wapi-qr-attempts', String(qr.attempts));
    return c.body(new Uint8Array(buf));
  });

  r.post('/:id/throttle', zValidator('json', ThrottleBody), async (c) => {
    const id = resolveSessionId(c, c.req.param('id'));
    const { throttleMs } = c.req.valid('json');
    await getServices(c).session.setThrottle(id, throttleMs);
    return c.json({ ok: true, throttleMs });
  });

  return r;
}

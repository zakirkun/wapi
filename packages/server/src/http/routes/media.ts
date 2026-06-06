import { Hono } from 'hono';
import { AppError } from '../../core/errors.js';
import { getServices } from '../context.js';

export function mediaRouter(): Hono {
  const r = new Hono();

  r.get('/:id', async (c) => {
    const id = c.req.param('id');
    if (!id) throw AppError.validation('id required');
    const exp = Number(c.req.query('exp'));
    const sig = c.req.query('sig') ?? '';
    const got = await getServices(c).media.fetchSigned(id, exp, sig);
    c.header('content-type', got.mimetype);
    c.header('cache-control', 'private, max-age=3600');
    return c.body(new Uint8Array(got.bytes));
  });

  return r;
}

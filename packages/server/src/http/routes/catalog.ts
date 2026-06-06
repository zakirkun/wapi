import { Hono } from 'hono';
import { getServices, resolveSessionId } from '../context.js';

export function catalogRouter(): Hono {
  const r = new Hono();

  r.get('/products', async (c) => {
    const id = resolveSessionId(c);
    const items = c.req.query('sync') === '1'
      ? await getServices(c).catalog.syncProducts(id)
      : await getServices(c).catalog.listProducts(id);
    return c.json({ items });
  });

  r.get('/orders', async (c) => {
    const id = resolveSessionId(c);
    return c.json({ items: await getServices(c).catalog.listOrders(id) });
  });

  return r;
}

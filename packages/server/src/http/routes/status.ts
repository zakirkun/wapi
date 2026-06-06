import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { getServices, resolveSessionId } from '../context.js';

const PostBody = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), body: z.string().min(1).max(700) }),
  z.object({
    type: z.literal('image'),
    base64: z.string().min(1),
    mimetype: z.string().min(3),
    caption: z.string().optional(),
  }),
  z.object({
    type: z.literal('video'),
    base64: z.string().min(1),
    mimetype: z.string().min(3),
    caption: z.string().optional(),
  }),
]);

export function statusRouter(): Hono {
  const r = new Hono();

  r.post('/', zValidator('json', PostBody), async (c) => {
    const id = resolveSessionId(c);
    const body = c.req.valid('json');
    const out =
      body.type === 'text'
        ? await getServices(c).status.post(id, { type: 'text', body: body.body })
        : await getServices(c).status.post(id, {
            type: body.type,
            bytes: Buffer.from(body.base64.replace(/^data:[^;]+;base64,/, ''), 'base64'),
            mimetype: body.mimetype,
            caption: body.caption,
          });
    return c.json(out, 201);
  });

  return r;
}

import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { JidSchema } from '../schemas/common.js';
import { getServices, resolveSessionId } from '../context.js';

const FlagBody = z.object({ value: z.boolean() });
const MuteBody = z.object({ durationSec: z.number().int().min(60).max(31_536_000).nullable() });

export function chatsRouter(): Hono {
  const r = new Hono();

  r.get('/', async (c) => {
    const id = resolveSessionId(c);
    const items = await getServices(c).chat.list(id);
    return c.json({ items });
  });

  r.get('/:jid', async (c) => {
    const id = resolveSessionId(c);
    const jid = JidSchema.parse(c.req.param('jid'));
    const item = await getServices(c).chat.get(id, jid);
    return c.json({ item });
  });

  r.post('/:jid/archive', zValidator('json', FlagBody), async (c) => {
    const id = resolveSessionId(c);
    const jid = JidSchema.parse(c.req.param('jid'));
    await getServices(c).chat.archive(id, jid, c.req.valid('json').value);
    return c.json({ ok: true });
  });

  r.post('/:jid/pin', zValidator('json', FlagBody), async (c) => {
    const id = resolveSessionId(c);
    const jid = JidSchema.parse(c.req.param('jid'));
    await getServices(c).chat.pin(id, jid, c.req.valid('json').value);
    return c.json({ ok: true });
  });

  r.post('/:jid/mute', zValidator('json', MuteBody), async (c) => {
    const id = resolveSessionId(c);
    const jid = JidSchema.parse(c.req.param('jid'));
    await getServices(c).chat.mute(id, jid, c.req.valid('json').durationSec);
    return c.json({ ok: true });
  });

  r.post('/:jid/clear', async (c) => {
    const id = resolveSessionId(c);
    const jid = JidSchema.parse(c.req.param('jid'));
    await getServices(c).chat.clear(id, jid);
    return c.json({ ok: true });
  });

  r.delete('/:jid', async (c) => {
    const id = resolveSessionId(c);
    const jid = JidSchema.parse(c.req.param('jid'));
    await getServices(c).chat.delete(id, jid);
    return c.json({ ok: true });
  });

  return r;
}

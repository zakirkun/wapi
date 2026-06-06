import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { JidSchema } from '../schemas/common.js';
import { getServices, resolveSessionId } from '../context.js';

const CreateBody = z.object({
  subject: z.string().min(1).max(100),
  participants: z.array(JidSchema).min(1),
});
const ParticipantsBody = z.object({
  action: z.enum(['add', 'remove', 'promote', 'demote']),
  participants: z.array(JidSchema).min(1),
});
const SubjectBody = z.object({ subject: z.string().min(1).max(100) });
const PictureBody = z.object({ base64: z.string().min(1) });

export function groupsRouter(): Hono {
  const r = new Hono();

  r.post('/', zValidator('json', CreateBody), async (c) => {
    const id = resolveSessionId(c);
    const { jid } = await getServices(c).group.create(id, c.req.valid('json'));
    return c.json({ jid }, 201);
  });

  r.get('/:jid', async (c) => {
    const id = resolveSessionId(c);
    const jid = JidSchema.parse(c.req.param('jid'));
    return c.json({ item: await getServices(c).group.get(id, jid) });
  });

  r.post('/:jid/participants', zValidator('json', ParticipantsBody), async (c) => {
    const id = resolveSessionId(c);
    const jid = JidSchema.parse(c.req.param('jid'));
    await getServices(c).group.participants(id, { groupJid: jid, ...c.req.valid('json') });
    return c.json({ ok: true });
  });

  r.post('/:jid/subject', zValidator('json', SubjectBody), async (c) => {
    const id = resolveSessionId(c);
    const jid = JidSchema.parse(c.req.param('jid'));
    await getServices(c).group.setSubject(id, jid, c.req.valid('json').subject);
    return c.json({ ok: true });
  });

  r.post('/:jid/picture', zValidator('json', PictureBody), async (c) => {
    const id = resolveSessionId(c);
    const jid = JidSchema.parse(c.req.param('jid'));
    const buf = Buffer.from(
      c.req.valid('json').base64.replace(/^data:[^;]+;base64,/, ''),
      'base64',
    );
    await getServices(c).group.setPicture(id, jid, buf);
    return c.json({ ok: true });
  });

  r.post('/:jid/invite-link/refresh', async (c) => {
    const id = resolveSessionId(c);
    const jid = JidSchema.parse(c.req.param('jid'));
    return c.json(await getServices(c).group.refreshInvite(id, jid));
  });

  r.post('/:jid/leave', async (c) => {
    const id = resolveSessionId(c);
    const jid = JidSchema.parse(c.req.param('jid'));
    await getServices(c).group.leave(id, jid);
    return c.json({ ok: true });
  });

  return r;
}

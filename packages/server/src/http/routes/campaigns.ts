import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { JidSchema } from '../schemas/common.js';
import { getServices, resolveSessionId } from '../context.js';

const CreateBody = z.object({
  name: z.string().min(1).max(80),
  templateId: z.string().optional(),
  inlineBody: z.string().min(1).max(4096).optional(),
  inlineType: z.enum(['TEXT']).optional(),
  scheduledAt: z.string().datetime().optional(),
  targets: z
    .array(z.object({ toJid: JidSchema, vars: z.record(z.unknown()).optional() }))
    .max(10_000)
    .optional(),
});

const ListQuery = z.object({
  status: z
    .enum(['DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED', 'COMPLETED', 'CANCELLED', 'FAILED'])
    .optional(),
});

const TargetsBody = z.object({
  items: z
    .array(z.object({ toJid: JidSchema, vars: z.record(z.unknown()).optional() }))
    .min(1)
    .max(10_000),
});

export function campaignsRouter(): Hono {
  const r = new Hono();

  r.post('/', zValidator('json', CreateBody), async (c) => {
    const sessionId = resolveSessionId(c);
    const body = c.req.valid('json');
    const ctx = c.get('sessionCtx');
    const created = await getServices(c).campaign.create({
      sessionId,
      name: body.name,
      templateId: body.templateId,
      inlineBody: body.inlineBody,
      inlineType: body.inlineType,
      scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
      createdBy: ctx?.sessionName ?? null,
      targets: body.targets,
    });
    return c.json(created, 201);
  });

  r.get('/', zValidator('query', ListQuery), async (c) => {
    const sessionId = resolveSessionId(c);
    const items = await getServices(c).campaign.list(sessionId, c.req.valid('query').status);
    return c.json({ items });
  });

  r.get('/:id', async (c) => {
    const out = await getServices(c).campaign.get(c.req.param('id')!);
    return c.json(out);
  });

  r.post('/:id/targets', zValidator('json', TargetsBody), async (c) => {
    const items = await getServices(c).campaign.addTargets(
      c.req.param('id')!,
      c.req.valid('json').items,
    );
    return c.json({ items }, 201);
  });

  r.get('/:id/targets', async (c) => {
    const limit = Math.min(Number(c.req.query('limit') ?? 100), 500);
    const offset = Math.max(Number(c.req.query('offset') ?? 0), 0);
    const items = await getServices(c).campaign.listTargets(c.req.param('id')!, { limit, offset });
    return c.json({ items });
  });

  r.delete('/:id/targets/:targetId', async (c) => {
    await getServices(c).campaign.deleteTarget(c.req.param('targetId')!);
    return c.json({ ok: true });
  });

  r.post('/:id/start', async (c) => {
    await getServices(c).campaign.start(c.req.param('id')!);
    return c.json({ ok: true });
  });
  r.post('/:id/pause', async (c) => {
    await getServices(c).campaign.pause(c.req.param('id')!);
    return c.json({ ok: true });
  });
  r.post('/:id/resume', async (c) => {
    await getServices(c).campaign.resume(c.req.param('id')!);
    return c.json({ ok: true });
  });
  r.post('/:id/cancel', async (c) => {
    await getServices(c).campaign.cancel(c.req.param('id')!);
    return c.json({ ok: true });
  });

  return r;
}

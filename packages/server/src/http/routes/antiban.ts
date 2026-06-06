import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { AppError } from '../../core/errors.js';
import { getServices, resolveSessionId } from '../context.js';

const LimitsBody = z.object({
  minuteCap: z.number().int().min(1).max(10_000).optional(),
  hourlyCap: z.number().int().min(1).max(100_000).optional(),
  dailyCap: z.number().int().min(1).max(1_000_000).optional(),
  recipientCooldownSec: z.number().int().min(0).max(86_400).optional(),
});

const WarmupBody = z.object({
  enabled: z.boolean().optional(),
  reset: z.boolean().optional(),
  override: z.record(z.coerce.number().int().nonnegative(), z.number().int().positive()).nullable().optional(),
});

const MimicryBody = z.object({
  enabled: z.boolean().optional(),
  jitterPct: z.number().int().min(0).max(100).optional(),
});

const PauseBody = z.object({
  pausedUntil: z.string().datetime().nullable(),
  reason: z.string().max(200).optional(),
});

export function antibanRouter(): Hono {
  const r = new Hono();

  // Read current limits + usage + warmup + pause.
  r.get('/sessions/:id/limits', async (c) => {
    const id = resolveSessionId(c, c.req.param('id'));
    const s = await getServices(c).session.get(id);
    const usage = await getServices(c).rateLimiter.inspect(id);
    const warmup = getServices(c).warmup.computeCap({
      enabled: s.warmupEnabled,
      startedAt: s.warmupStartedAt,
      configuredDailyCap: s.dailyCap,
      override: s.warmupOverride,
      now: new Date(),
    });
    return c.json({
      caps: {
        minute: s.minuteCap,
        hour: s.hourlyCap,
        day: s.dailyCap,
        recipientCooldownSec: s.recipientCooldownSec,
      },
      effectiveDailyCap: warmup.dailyCap,
      warmup: {
        enabled: s.warmupEnabled,
        startedAt: s.warmupStartedAt,
        day: warmup.day,
        active: warmup.active,
        override: s.warmupOverride,
      },
      mimicry: { enabled: s.mimicryEnabled, jitterPct: s.jitterPct },
      pause: { pausedUntil: s.pausedUntil, reason: s.pausedReason },
      usage,
    });
  });

  r.post('/sessions/:id/limits', zValidator('json', LimitsBody), async (c) => {
    const id = resolveSessionId(c, c.req.param('id'));
    const body = c.req.valid('json');
    if (Object.keys(body).length === 0) throw AppError.validation('no fields to update');
    await getServices(c).session.setLimits(id, body);
    return c.json({ ok: true });
  });

  r.post('/sessions/:id/warmup', zValidator('json', WarmupBody), async (c) => {
    const id = resolveSessionId(c, c.req.param('id'));
    const body = c.req.valid('json');
    await getServices(c).session.setWarmup(id, body);
    return c.json({ ok: true });
  });

  r.post('/sessions/:id/mimicry', zValidator('json', MimicryBody), async (c) => {
    const id = resolveSessionId(c, c.req.param('id'));
    const body = c.req.valid('json');
    await getServices(c).session.setMimicry(id, {
      mimicryEnabled: body.enabled,
      jitterPct: body.jitterPct,
    });
    return c.json({ ok: true });
  });

  r.post('/sessions/:id/pause', zValidator('json', PauseBody), async (c) => {
    const id = resolveSessionId(c, c.req.param('id'));
    const body = c.req.valid('json');
    const until = body.pausedUntil ? new Date(body.pausedUntil) : null;
    await getServices(c).session.setPause(id, until, body.reason ?? null);
    return c.json({ ok: true });
  });

  r.delete('/sessions/:id/limits/usage', async (c) => {
    const id = resolveSessionId(c, c.req.param('id'));
    await getServices(c).rateLimiter.reset(id);
    return c.json({ ok: true });
  });

  return r;
}

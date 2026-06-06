import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { JidSchema } from '../schemas/common.js';
import { getServices, resolveSessionId } from '../context.js';

const TextBody = z.object({
  to: JidSchema,
  body: z.string().min(1).max(4096),
  quotedWaId: z.string().optional(),
  mentions: z.array(z.string()).optional(),
});

const MediaBody = z.object({
  to: JidSchema,
  type: z.enum(['image', 'video', 'audio', 'ptt', 'document', 'sticker']),
  /** base64-encoded bytes, or data URL */
  base64: z.string().min(1),
  mimetype: z.string().min(3),
  filename: z.string().optional(),
  caption: z.string().optional(),
  isViewOnce: z.boolean().optional(),
  quotedWaId: z.string().optional(),
});

const LocationBody = z.object({
  to: JidSchema,
  lat: z.number(),
  lng: z.number(),
  name: z.string().optional(),
  address: z.string().optional(),
});

const ContactBody = z.object({
  to: JidSchema,
  contacts: z.array(z.string()).min(1),
});

const ListBody = z.object({
  to: JidSchema,
  buttonText: z.string().min(1),
  description: z.string().min(1),
  title: z.string().optional(),
  footer: z.string().optional(),
  sections: z
    .array(
      z.object({
        title: z.string(),
        rows: z
          .array(z.object({ rowId: z.string(), title: z.string(), description: z.string().optional() }))
          .min(1),
      }),
    )
    .min(1),
});

const ButtonsBody = z.object({
  to: JidSchema,
  body: z.string().min(1),
  footer: z.string().optional(),
  buttons: z.array(z.object({ id: z.string(), text: z.string() })).min(1).max(3),
});

const PollBody = z.object({
  to: JidSchema,
  name: z.string().min(1),
  choices: z.array(z.string()).min(2).max(12),
  selectableCount: z.number().int().min(1).max(12).optional(),
});

const ReactionBody = z.object({ to: JidSchema, waId: z.string(), emoji: z.string().nullable() });
const EditBody = z.object({ body: z.string().min(1).max(4096) });
const ListQuery = z.object({
  chatId: JidSchema.optional(),
  before: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

function decodeBase64(input: string): Buffer {
  const b64 = input.startsWith('data:') ? input.replace(/^data:[^;]+;base64,/, '') : input;
  return Buffer.from(b64, 'base64');
}

export function messagesRouter(): Hono {
  const r = new Hono();

  r.post('/text', zValidator('json', TextBody), async (c) => {
    const id = resolveSessionId(c);
    const idemKey = c.req.header('idempotency-key') ?? null;
    const row = await getServices(c).messaging.sendText(id, c.req.valid('json'), { idemKey });
    return c.json({ id: row.id, waId: row.waId, status: row.status }, 201);
  });

  r.post('/media', zValidator('json', MediaBody), async (c) => {
    const id = resolveSessionId(c);
    const idemKey = c.req.header('idempotency-key') ?? null;
    const body = c.req.valid('json');
    const bytes = decodeBase64(body.base64);
    const row = await getServices(c).messaging.sendMedia(
      id,
      {
        to: body.to,
        type: body.type,
        bytes,
        mimetype: body.mimetype,
        filename: body.filename,
        caption: body.caption,
        isViewOnce: body.isViewOnce,
        quotedWaId: body.quotedWaId,
      },
      { idemKey },
    );
    return c.json({ id: row.id, waId: row.waId, status: row.status }, 201);
  });

  r.post('/location', zValidator('json', LocationBody), async (c) => {
    const id = resolveSessionId(c);
    const idemKey = c.req.header('idempotency-key') ?? null;
    const row = await getServices(c).messaging.sendLocation(id, c.req.valid('json'), { idemKey });
    return c.json({ id: row.id, waId: row.waId, status: row.status }, 201);
  });

  r.post('/contact', zValidator('json', ContactBody), async (c) => {
    const id = resolveSessionId(c);
    const idemKey = c.req.header('idempotency-key') ?? null;
    const row = await getServices(c).messaging.sendContact(id, c.req.valid('json'), { idemKey });
    return c.json({ id: row.id, waId: row.waId, status: row.status }, 201);
  });

  r.post('/list', zValidator('json', ListBody), async (c) => {
    const id = resolveSessionId(c);
    const idemKey = c.req.header('idempotency-key') ?? null;
    const row = await getServices(c).messaging.sendList(id, c.req.valid('json'), { idemKey });
    return c.json({ id: row.id, waId: row.waId, status: row.status }, 201);
  });

  r.post('/buttons', zValidator('json', ButtonsBody), async (c) => {
    const id = resolveSessionId(c);
    const idemKey = c.req.header('idempotency-key') ?? null;
    const row = await getServices(c).messaging.sendButtons(id, c.req.valid('json'), { idemKey });
    return c.json({ id: row.id, waId: row.waId, status: row.status }, 201);
  });

  r.post('/poll', zValidator('json', PollBody), async (c) => {
    const id = resolveSessionId(c);
    const idemKey = c.req.header('idempotency-key') ?? null;
    const row = await getServices(c).messaging.sendPoll(id, c.req.valid('json'), { idemKey });
    return c.json({ id: row.id, waId: row.waId, status: row.status }, 201);
  });

  r.post('/reaction', zValidator('json', ReactionBody), async (c) => {
    const id = resolveSessionId(c);
    await getServices(c).messaging.sendReaction(id, c.req.valid('json'));
    return c.json({ ok: true });
  });

  r.post('/:waId/edit', zValidator('json', EditBody), async (c) => {
    const id = resolveSessionId(c);
    await getServices(c).messaging.edit(id, c.req.param('waId')!, c.req.valid('json').body);
    return c.json({ ok: true });
  });

  r.delete('/:waId', async (c) => {
    const id = resolveSessionId(c);
    const forEveryone = c.req.query('forEveryone') !== 'false';
    await getServices(c).messaging.delete(id, c.req.param('waId')!, forEveryone);
    return c.json({ ok: true });
  });

  r.post('/:waId/read', async (c) => {
    const id = resolveSessionId(c);
    await getServices(c).messaging.markRead(id, c.req.param('waId')!);
    return c.json({ ok: true });
  });

  r.get('/', zValidator('query', ListQuery), async (c) => {
    const id = resolveSessionId(c);
    const q = c.req.valid('query');
    const items = await getServices(c).messaging.list({
      sessionId: id,
      chatId: q.chatId,
      before: q.before ? new Date(q.before) : undefined,
      limit: q.limit,
    });
    return c.json({ items });
  });

  return r;
}

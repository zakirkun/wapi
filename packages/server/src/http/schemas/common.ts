import { z } from '@hono/zod-openapi';

export const ErrorResponseSchema = z
  .object({
    error: z.object({
      code: z.string().openapi({ example: 'VALIDATION' }),
      message: z.string().openapi({ example: 'invalid input' }),
      details: z.unknown().optional(),
      correlationId: z.string().optional(),
    }),
  })
  .openapi('ErrorResponse');

export const JidSchema = z
  .string()
  .regex(/^[0-9]+(@[cg]\.us|@s\.whatsapp\.net)?$/, 'invalid jid or phone number')
  .openapi({ example: '5511999999999@c.us' });

export const SessionIdParam = z.object({
  id: z.string().min(1).openapi({ param: { name: 'id', in: 'path' }, example: 'clx...' }),
});

export const WaIdParam = z.object({
  waId: z.string().min(1).openapi({ param: { name: 'waId', in: 'path' } }),
});

export const IdempotencyHeader = z.object({
  'idempotency-key': z.string().min(8).max(128).optional(),
});

export const PaginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: z.string().datetime().optional(),
  chatId: JidSchema.optional(),
});

import type { Context, Next } from 'hono';
import { createMiddleware } from 'hono/factory';
import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';

export function loggerMiddleware(rootLogger: Logger) {
  return createMiddleware(async (c: Context, next: Next) => {
    const correlationId = c.req.header('x-correlation-id') ?? randomUUID();
    const log = rootLogger.child({
      correlationId,
      method: c.req.method,
      path: c.req.path,
    });
    c.set('logger' as never, log);
    c.header('x-correlation-id', correlationId);
    const start = Date.now();
    await next();
    log.info({ status: c.res.status, durationMs: Date.now() - start }, 'request');
  });
}

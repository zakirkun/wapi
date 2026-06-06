import { randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import { ZodError } from 'zod';
import { AppError, isAppError } from '../../core/errors.js';
import type { Logger } from 'pino';

export function errorHandler(logger: Logger) {
  return (err: Error, c: Context): Response => {
    const correlationId = c.req.header('x-correlation-id') ?? randomUUID();
    if (isAppError(err)) {
      logger.warn(
        { code: err.code, status: err.status, correlationId, msg: err.message },
        'app error',
      );
      return c.json(
        {
          error: {
            code: err.code,
            message: err.message,
            details: err.details ?? undefined,
            correlationId,
          },
        },
        err.status as 400,
      );
    }
    if (err instanceof ZodError) {
      logger.warn({ correlationId, issues: err.issues }, 'validation error');
      return c.json(
        {
          error: {
            code: 'VALIDATION',
            message: 'invalid request',
            details: err.flatten(),
            correlationId,
          },
        },
        400,
      );
    }
    logger.error({ err, correlationId }, 'unhandled error');
    const internal = AppError.internal();
    return c.json(
      { error: { code: internal.code, message: internal.message, correlationId } },
      500,
    );
  };
}

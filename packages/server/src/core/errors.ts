/**
 * Centralised error codes. Keep stable — leak to API consumers.
 */
export type ErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'SESSION_NOT_FOUND'
  | 'SESSION_NOT_CONNECTED'
  | 'SESSION_BANNED'
  | 'SESSION_PAIRING'
  | 'INVALID_JID'
  | 'MEDIA_TOO_LARGE'
  | 'MEDIA_NOT_FOUND'
  | 'MEDIA_FETCH_FAILED'
  | 'MEDIA_PIPELINE_TIMEOUT'
  | 'WPP_TIMEOUT'
  | 'WPP_RATE_LIMIT'
  | 'WPP_INTERNAL'
  | 'WEBHOOK_INVALID'
  | 'CAMPAIGN_NOT_FOUND'
  | 'CAMPAIGN_INVALID_STATE'
  | 'TEMPLATE_NOT_FOUND'
  | 'TEMPLATE_VARS_MISSING'
  | 'OPTED_OUT'
  | 'WS_BUFFER_OVERFLOW'
  | 'RATE_LIMITED'
  | 'SESSION_PAUSED'
  | 'INTERNAL';

export interface AppErrorOptions {
  code: ErrorCode;
  status: number;
  message: string;
  details?: unknown;
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(opts: AppErrorOptions) {
    super(opts.message);
    this.name = 'AppError';
    this.code = opts.code;
    this.status = opts.status;
    this.details = opts.details;
    if (opts.cause !== undefined) {
      (this as { cause?: unknown }).cause = opts.cause;
    }
  }

  static unauthorized(message = 'unauthorized'): AppError {
    return new AppError({ code: 'UNAUTHORIZED', status: 401, message });
  }

  static forbidden(message = 'forbidden'): AppError {
    return new AppError({ code: 'FORBIDDEN', status: 403, message });
  }

  static validation(message: string, details?: unknown): AppError {
    return new AppError({ code: 'VALIDATION', status: 400, message, details });
  }

  static notFound(message = 'not found'): AppError {
    return new AppError({ code: 'NOT_FOUND', status: 404, message });
  }

  static sessionNotFound(id: string): AppError {
    return new AppError({
      code: 'SESSION_NOT_FOUND',
      status: 404,
      message: `session ${id} not found`,
    });
  }

  static sessionNotConnected(id: string): AppError {
    return new AppError({
      code: 'SESSION_NOT_CONNECTED',
      status: 409,
      message: `session ${id} not connected`,
    });
  }

  static invalidJid(jid: string): AppError {
    return new AppError({
      code: 'INVALID_JID',
      status: 400,
      message: `invalid jid: ${jid}`,
    });
  }

  static mediaTooLarge(size: number, max: number): AppError {
    return new AppError({
      code: 'MEDIA_TOO_LARGE',
      status: 413,
      message: `media ${size} bytes exceeds limit ${max}`,
    });
  }

  static mediaNotFound(): AppError {
    return new AppError({ code: 'MEDIA_NOT_FOUND', status: 404, message: 'media not found' });
  }

  static wppInternal(message: string, cause?: unknown): AppError {
    return new AppError({ code: 'WPP_INTERNAL', status: 502, message, cause });
  }

  static idempotencyConflict(): AppError {
    return new AppError({
      code: 'IDEMPOTENCY_CONFLICT',
      status: 409,
      message: 'idempotency key reused with different payload',
    });
  }

  static internal(message = 'internal error', cause?: unknown): AppError {
    return new AppError({ code: 'INTERNAL', status: 500, message, cause });
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}

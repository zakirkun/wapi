import type { Context, Next } from 'hono';
import { createMiddleware } from 'hono/factory';
import { AppError } from '../../core/errors.js';
import type { SessionContext } from '../../core/domain/index.js';
import type { ISessionRepo } from '../../core/ports/repos.js';
import type { Env } from '../../env.js';

export interface AuthDeps {
  sessionRepo: ISessionRepo;
  env: Pick<Env, 'MASTER_API_KEY'>;
}

declare module 'hono' {
  interface ContextVariableMap {
    sessionCtx: SessionContext;
  }
}

function extractToken(c: Context): string | null {
  const h = c.req.header('authorization');
  if (!h) return null;
  const match = /^Bearer\s+(.+)$/i.exec(h.trim());
  return match ? (match[1] ?? null) : null;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Resolves bearer token → SessionContext. Master key is also accepted. */
export function authMiddleware(deps: AuthDeps) {
  return createMiddleware(async (c: Context, next: Next) => {
    const token = extractToken(c);
    if (!token) throw AppError.unauthorized();
    if (timingSafeEqual(token, deps.env.MASTER_API_KEY)) {
      c.set('sessionCtx', { sessionId: 'master', sessionName: 'master', isMaster: true });
      return next();
    }
    const session = await deps.sessionRepo.findByApiKey(token);
    if (!session) throw AppError.unauthorized();
    c.set('sessionCtx', {
      sessionId: session.id,
      sessionName: session.name,
      isMaster: false,
    });
    return next();
  });
}

export function requireMaster() {
  return createMiddleware(async (c: Context, next: Next) => {
    const ctx = c.get('sessionCtx');
    if (!ctx?.isMaster) throw AppError.forbidden('master api key required');
    return next();
  });
}

export function requireSession() {
  return createMiddleware(async (c: Context, next: Next) => {
    const ctx = c.get('sessionCtx');
    if (!ctx || ctx.isMaster) {
      throw AppError.unauthorized('session-scoped api key required');
    }
    return next();
  });
}

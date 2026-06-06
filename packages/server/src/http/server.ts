import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { swaggerUI } from '@hono/swagger-ui';
import type { Logger } from 'pino';
import type { ISessionRepo } from '../core/ports/repos.js';
import type { Env } from '../env.js';
import { authMiddleware } from './middleware/auth.js';
import { errorHandler } from './middleware/error.js';
import { loggerMiddleware } from './middleware/logger.js';
import { sessionsRouter } from './routes/sessions.js';
import { messagesRouter } from './routes/messages.js';
import { chatsRouter } from './routes/chats.js';
import { groupsRouter } from './routes/groups.js';
import { profileRouter } from './routes/profile.js';
import { labelsRouter } from './routes/labels.js';
import { statusRouter } from './routes/status.js';
import { catalogRouter } from './routes/catalog.js';
import { webhooksRouter } from './routes/webhooks.js';
import { mediaRouter } from './routes/media.js';
import { healthRouter } from './routes/health.js';
import { campaignsRouter } from './routes/campaigns.js';
import { templatesRouter } from './routes/templates.js';
import { optoutsRouter } from './routes/optouts.js';
import { pollsRouter } from './routes/polls.js';
import { mediaJobsRouter } from './routes/media-jobs.js';
import { antibanRouter } from './routes/antiban.js';
import { wsRouter } from './routes/ws.js';
import { buildOpenApi } from '../infra/openapi/registry.js';
import type { AppServices } from './context.js';
import type { WsServer } from '../infra/ws/ws-server.js';
import type { UpgradeWebSocket } from 'hono/ws';

export interface ServerDeps {
  env: Env;
  logger: Logger;
  sessionRepo: ISessionRepo;
  services: AppServices;
  ws: WsServer;
  /** Optional pre-built Hono app (so caller can wire node-ws upgrade hooks first). */
  app?: Hono;
  /** Provided by `createNodeWebSocket({ app })` after Hono app is built. */
  upgradeWebSocket?: UpgradeWebSocket;
  ready: () => Promise<boolean>;
}

export function buildServer(deps: ServerDeps): Hono {
  const app = deps.app ?? new Hono();
  app.onError(errorHandler(deps.logger));
  app.use('*', secureHeaders());
  if (deps.env.CORS_ALLOWLIST.length) {
    app.use('*', cors({ origin: deps.env.CORS_ALLOWLIST, credentials: true }));
  }
  app.use('*', loggerMiddleware(deps.logger));
  app.use('*', async (c, next) => {
    c.set('services' as never, deps.services);
    return next();
  });

  app.route('/', healthRouter({ ready: deps.ready }));
  app.get('/openapi.json', (c) => c.json(buildOpenApi()));
  app.get('/docs', swaggerUI({ url: '/openapi.json' }));

  // Public-ish (signed): media downloads. Auth-free, signature enforces access.
  app.route('/v1/media', mediaRouter());

  // WebSocket upgrade: bound only when upgrade fn supplied (skipped in spec-only mode).
  if (deps.upgradeWebSocket) {
    app.route(
      '/v1',
      wsRouter({
        sessionRepo: deps.sessionRepo,
        ws: deps.ws,
        env: deps.env,
        upgradeWebSocket: deps.upgradeWebSocket,
      }),
    );
  }

  // Authed routes from here.
  const auth = authMiddleware({ sessionRepo: deps.sessionRepo, env: deps.env });
  const v1 = new Hono();
  v1.use('*', auth);
  v1.route('/sessions', sessionsRouter());
  v1.route('/messages', messagesRouter());
  v1.route('/chats', chatsRouter());
  v1.route('/groups', groupsRouter());
  v1.route('/profile', profileRouter());
  v1.route('/labels', labelsRouter());
  v1.route('/status', statusRouter());
  v1.route('/catalog', catalogRouter());
  v1.route('/webhooks', webhooksRouter());
  v1.route('/campaigns', campaignsRouter());
  v1.route('/templates', templatesRouter());
  v1.route('/optouts', optoutsRouter());
  v1.route('/polls', pollsRouter());
  v1.route('/media-jobs', mediaJobsRouter());
  v1.route('/', antibanRouter());
  app.route('/v1', v1);

  return app;
}

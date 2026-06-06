import { serve } from '@hono/node-server';
import { createNodeWebSocket } from '@hono/node-ws';
import { loadEnv } from './env.js';
import { getLogger } from './logger.js';
import { buildContainer } from './container.js';
import { buildServer } from './http/server.js';
import { disconnectPrisma } from './infra/db/prisma.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const logger = getLogger();

  const container = buildContainer(env, logger);
  container.inbound.attach();

  const { Hono } = await import('hono');
  const app = new Hono();
  const { upgradeWebSocket, injectWebSocket } = createNodeWebSocket({ app });

  buildServer({
    app,
    env,
    logger,
    sessionRepo: container.sessionRepo,
    services: container.services,
    ws: container.wsServer,
    upgradeWebSocket,
    ready: async () => true,
  });

  const server = serve(
    { fetch: app.fetch, hostname: env.HTTP_HOST, port: env.HTTP_PORT },
    (info) => {
      logger.info(
        { host: env.HTTP_HOST, port: info.port },
        'wapi listening — docs at /docs, openapi at /openapi.json',
      );
    },
  );
  injectWebSocket(server);

  void container.services.session
    .revive()
    .then(({ ok, failed }) =>
      logger.info({ ok: ok.length, failed: failed.length }, 'session revive done'),
    )
    .catch((err) => logger.warn({ err }, 'session revive failed'));

  const shutdown = async (signal: string): Promise<void> => {
    logger.warn({ signal }, 'shutting down');
    server.close();
    if (container.ioRatioInterval) clearInterval(container.ioRatioInterval);
    await container.wsServer.closeAll().catch(() => undefined);
    await container.webhookQueue.close().catch(() => undefined);
    await container.campaignDispatcher.close().catch(() => undefined);
    await container.mediaPipeline.close().catch(() => undefined);
    await container.gateway.closeAll().catch(() => undefined);
    await container.antibanRedis.quit().catch(() => undefined);
    await disconnectPrisma();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});

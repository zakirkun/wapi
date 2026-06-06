/**
 * Media worker process. Runs the BullMQ worker that processes media pipeline
 * jobs (transcode + thumbnail). Run as a separate process in production:
 *   WORKER_ROLE=media node packages/server/dist/workers/media.worker.js
 */
import { loadEnv } from '../env.js';
import { getLogger } from '../logger.js';
import { buildContainer } from '../container.js';
import { disconnectPrisma } from '../infra/db/prisma.js';

async function main(): Promise<void> {
  process.env.WORKER_ROLE = 'media';
  const env = loadEnv();
  const logger = getLogger().child({ role: 'media-worker' });

  if (env.WORKER_ROLE !== 'media' && env.WORKER_ROLE !== 'all') {
    logger.warn({ role: env.WORKER_ROLE }, 'WORKER_ROLE is not media; exiting');
    process.exit(0);
  }

  const container = buildContainer(env, logger);
  logger.info(
    {
      concurrency: env.MEDIA_WORKER_CONCURRENCY,
      ffmpeg: env.FFMPEG_PATH,
      mediaDir: env.MEDIA_DIR,
    },
    'media worker started',
  );

  const shutdown = async (signal: string): Promise<void> => {
    logger.warn({ signal }, 'media worker shutting down');
    await container.mediaPipeline.close().catch(() => undefined);
    await container.webhookQueue.close().catch(() => undefined);
    await disconnectPrisma();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  // Keep process alive (BullMQ Worker holds connection open).
  await new Promise<void>(() => {});
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});

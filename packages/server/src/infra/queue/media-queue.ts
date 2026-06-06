import { Queue, Worker, type ConnectionOptions, type JobsOptions } from 'bullmq';
import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { IMediaStore } from '../../core/ports/media-store.js';
import type { IMediaJobRepo, MediaJobKind } from '../../core/ports/v2-repos.js';
import type {
  IMediaPipelineQueue,
  MediaPipelineEnqueueInput,
} from '../../core/ports/media-pipeline-queue.js';
import type { IWebhookQueue } from '../../core/ports/webhook-queue.js';
import { runPipelineJob } from './pipeline-runner.js';

interface MediaJobData {
  jobId: string;
  sessionId: string;
  sourceRef: string;
  kind: MediaJobKind;
  messageId: string | null;
}

const QUEUE_NAME = 'wapi-media';

export interface BullMediaPipelineDeps {
  redisUrl: string;
  logger: Logger;
  jobRepo: IMediaJobRepo;
  mediaStore: IMediaStore;
  webhooks: IWebhookQueue;
  ffmpegPath: string;
  thumbnailUpdater: (sessionId: string, messageId: string, thumbUrl: string) => Promise<void>;
  pipelineMaxBytes: number;
  jobTimeoutMs: number;
  workerConcurrency: number;
  /** When false, queue persists jobs but worker does not run in this process. */
  runWorker: boolean;
}

export class BullMediaPipelineQueue implements IMediaPipelineQueue {
  private readonly queue: Queue<MediaJobData>;
  private readonly worker: Worker<MediaJobData> | null;
  private readonly redis: Redis;

  constructor(private readonly deps: BullMediaPipelineDeps) {
    this.redis = new Redis(deps.redisUrl, { maxRetriesPerRequest: null });
    const connection: ConnectionOptions = this.redis as unknown as ConnectionOptions;
    this.queue = new Queue<MediaJobData>(QUEUE_NAME, { connection });
    this.worker = deps.runWorker
      ? new Worker<MediaJobData>(
          QUEUE_NAME,
          async (job) => this.process(job.data),
          { connection, concurrency: deps.workerConcurrency },
        )
      : null;
    this.worker?.on('failed', (job, err) => {
      deps.logger.warn(
        { jobId: job?.id, err: err?.message },
        'media pipeline job failed',
      );
    });
  }

  async enqueue(input: MediaPipelineEnqueueInput): Promise<{ jobId: string }> {
    const job = await this.deps.jobRepo.create({
      sessionId: input.sessionId,
      sourceRef: input.sourceRef,
      kind: input.kind,
    });
    const opts: JobsOptions = {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 1000 },
    };
    await this.queue.add(
      'process',
      {
        jobId: job.id,
        sessionId: input.sessionId,
        sourceRef: input.sourceRef,
        kind: input.kind,
        messageId: input.messageId ?? null,
      },
      opts,
    );
    return { jobId: job.id };
  }

  async runSync(input: MediaPipelineEnqueueInput, timeoutMs: number): Promise<string | null> {
    const job = await this.deps.jobRepo.create({
      sessionId: input.sessionId,
      sourceRef: input.sourceRef,
      kind: input.kind,
    });
    try {
      const result = await Promise.race([
        runPipelineJob({
          jobId: job.id,
          sessionId: input.sessionId,
          sourceRef: input.sourceRef,
          kind: input.kind,
          messageId: input.messageId ?? null,
          mediaStore: this.deps.mediaStore,
          jobRepo: this.deps.jobRepo,
          ffmpegPath: this.deps.ffmpegPath,
          maxBytes: this.deps.pipelineMaxBytes,
          jobTimeoutMs: this.deps.jobTimeoutMs,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('pipeline timeout')), timeoutMs),
        ),
      ]);
      return result.outputRef;
    } catch (err) {
      this.deps.logger.warn({ err }, 'sync pipeline failed');
      await this.deps.jobRepo.setFailed(job.id, err instanceof Error ? err.message : String(err));
      return null;
    }
  }

  async close(): Promise<void> {
    await this.worker?.close();
    await this.queue.close();
    await this.redis.quit();
  }

  private async process(data: MediaJobData): Promise<void> {
    const result = await runPipelineJob({
      jobId: data.jobId,
      sessionId: data.sessionId,
      sourceRef: data.sourceRef,
      kind: data.kind,
      messageId: data.messageId,
      mediaStore: this.deps.mediaStore,
      jobRepo: this.deps.jobRepo,
      ffmpegPath: this.deps.ffmpegPath,
      maxBytes: this.deps.pipelineMaxBytes,
      jobTimeoutMs: this.deps.jobTimeoutMs,
    });
    if (result.outputRef && data.kind === 'THUMBNAIL' && data.messageId) {
      const ref = this.deps.mediaStore.signedUrl(result.outputRef, 'image/webp');
      await this.deps.thumbnailUpdater(data.sessionId, data.messageId, ref).catch(() => undefined);
    }
    await this.deps.webhooks
      .enqueue({
        sessionId: data.sessionId,
        event: 'media.processed',
        payload: {
          jobId: data.jobId,
          sourceRef: data.sourceRef,
          outputRef: result.outputRef,
          kind: data.kind,
          durationMs: result.durationMs,
        },
      })
      .catch(() => undefined);
  }
}

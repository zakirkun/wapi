import { Queue, Worker, type ConnectionOptions, type JobsOptions } from 'bullmq';
import { createHmac, randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import type { WebhookEvent, WebhookEnvelope } from '../../core/domain/index.js';
import type { EnqueueInput, IWebhookQueue } from '../../core/ports/webhook-queue.js';
import type {
  IWebhookDeliveryRepo,
  IWebhookRepo,
  WebhookRow,
} from '../../core/ports/repos.js';
import type { Logger } from 'pino';

interface DeliveryJob {
  webhookId: string;
  deliveryId: string;
  url: string;
  secret: string;
  envelope: WebhookEnvelope;
}

const QUEUE_NAME = 'wapi-webhooks';

const BACKOFF_MS = [
  60_000, // 1m
  5 * 60_000, // 5m
  30 * 60_000, // 30m
  2 * 60 * 60_000, // 2h
  12 * 60 * 60_000, // 12h
  24 * 60 * 60_000, // 24h
];

export interface BullWebhookQueueDeps {
  redisUrl: string;
  webhookRepo: IWebhookRepo;
  deliveryRepo: IWebhookDeliveryRepo;
  timeoutMs: number;
  maxAttempts: number;
  logger: Logger;
}

export class BullWebhookQueue implements IWebhookQueue {
  private readonly queue: Queue<DeliveryJob>;
  private readonly worker: Worker<DeliveryJob>;
  private readonly redis: Redis;

  constructor(private readonly deps: BullWebhookQueueDeps) {
    this.redis = new Redis(deps.redisUrl, { maxRetriesPerRequest: null });
    const connection: ConnectionOptions = this.redis as unknown as ConnectionOptions;
    this.queue = new Queue<DeliveryJob>(QUEUE_NAME, { connection });
    this.worker = new Worker<DeliveryJob>(
      QUEUE_NAME,
      async (job) => this.deliver(job.data, job.attemptsMade + 1),
      {
        connection,
        concurrency: 8,
        settings: {
          backoffStrategy: (attemptsMade: number) =>
            BACKOFF_MS[Math.min(attemptsMade, BACKOFF_MS.length - 1)] ?? 24 * 60 * 60_000,
        },
      },
    );
    this.worker.on('failed', (job, err) => {
      deps.logger.warn(
        { jobId: job?.id, attempts: job?.attemptsMade, err: err?.message },
        'webhook delivery failed',
      );
    });
  }

  async enqueue(input: EnqueueInput): Promise<void> {
    const subs = await this.deps.webhookRepo.findActiveForEvent(input.sessionId, input.event);
    if (subs.length === 0) return;
    const envelope: WebhookEnvelope = {
      id: randomUUID(),
      event: input.event as WebhookEvent,
      sessionId: input.sessionId,
      timestamp: new Date().toISOString(),
      data: input.payload,
    };
    await Promise.all(subs.map((w) => this.enqueueOne(w, envelope)));
  }

  async close(): Promise<void> {
    await this.worker.close();
    await this.queue.close();
    await this.redis.quit();
  }

  private async enqueueOne(webhook: WebhookRow, envelope: WebhookEnvelope): Promise<void> {
    const delivery = await this.deps.deliveryRepo.create({
      webhookId: webhook.id,
      event: envelope.event,
      payload: envelope as unknown as Record<string, unknown>,
    });
    const opts: JobsOptions = {
      attempts: this.deps.maxAttempts,
      backoff: { type: 'custom' },
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 5000 },
    };
    await this.queue.add(
      'deliver',
      {
        webhookId: webhook.id,
        deliveryId: delivery.id,
        url: webhook.url,
        secret: webhook.secret,
        envelope,
      },
      opts,
    );
  }

  private async deliver(job: DeliveryJob, attemptsMade: number): Promise<void> {
    const body = JSON.stringify(job.envelope);
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac('sha256', job.secret).update(`${ts}.${body}`).digest('hex');

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.deps.timeoutMs);
    let response: Response;
    try {
      response = await fetch(job.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'wapi-webhook/1.0',
          'x-wapi-event': job.envelope.event,
          'x-wapi-timestamp': ts,
          'x-wapi-signature': `sha256=${sig}`,
          'x-wapi-delivery': job.deliveryId,
        },
        body,
        signal: ctrl.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      const next = nextAttemptDate(attemptsMade);
      const isLast = attemptsMade >= this.deps.maxAttempts;
      if (isLast) {
        await this.deps.deliveryRepo.markDead(job.deliveryId, errorMessage(err));
      } else {
        await this.deps.deliveryRepo.markFailed(
          job.deliveryId,
          attemptsMade,
          errorMessage(err),
          next,
        );
      }
      throw err;
    }
    clearTimeout(timer);

    if (response.ok) {
      await this.deps.deliveryRepo.markSuccess(job.deliveryId, response.status);
      return;
    }
    const next = nextAttemptDate(attemptsMade);
    const isLast = attemptsMade >= this.deps.maxAttempts;
    const errMsg = `HTTP ${response.status}`;
    if (isLast) {
      await this.deps.deliveryRepo.markDead(job.deliveryId, errMsg);
    } else {
      await this.deps.deliveryRepo.markFailed(job.deliveryId, attemptsMade, errMsg, next);
    }
    throw new Error(errMsg);
  }
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function nextAttemptDate(attemptsMade: number): Date | null {
  const idx = Math.min(attemptsMade, BACKOFF_MS.length - 1);
  const ms = BACKOFF_MS[idx];
  if (ms === undefined) return null;
  return new Date(Date.now() + ms);
}

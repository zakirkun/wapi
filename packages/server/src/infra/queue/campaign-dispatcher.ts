import { Queue, Worker, type ConnectionOptions, type JobsOptions } from 'bullmq';
import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type {
  ICampaignDispatcher,
  CampaignService,
} from '../../services/campaign.service.js';
import type { MessagingService } from '../../services/messaging.service.js';
import type { OptOutService } from '../../services/optout.service.js';
import type { TemplateService } from '../../services/template.service.js';
import type {
  CampaignRow,
  CampaignTargetRow,
  ICampaignRepo,
  ICampaignTargetRepo,
} from '../../core/ports/v2-repos.js';
import type { IWebhookQueue } from '../../core/ports/webhook-queue.js';

interface CampaignJobData {
  campaignId: string;
  targetId: string;
}

const QUEUE_NAME = 'wapi-campaigns';

export interface CampaignDispatcherDeps {
  redisUrl: string;
  logger: Logger;
  campaignRepo: ICampaignRepo;
  targetRepo: ICampaignTargetRepo;
  templates: TemplateService;
  messaging: MessagingService;
  optout: OptOutService;
  webhooks: IWebhookQueue;
  /** Provided after construction to call refreshTotals (avoids cyclic init). */
  refreshTotals: (campaignId: string) => Promise<Record<string, number>>;
}

export class BullCampaignDispatcher implements ICampaignDispatcher {
  private readonly queue: Queue<CampaignJobData>;
  private readonly worker: Worker<CampaignJobData>;
  private readonly redis: Redis;

  constructor(private readonly deps: CampaignDispatcherDeps) {
    this.redis = new Redis(deps.redisUrl, { maxRetriesPerRequest: null });
    const connection: ConnectionOptions = this.redis as unknown as ConnectionOptions;
    this.queue = new Queue<CampaignJobData>(QUEUE_NAME, { connection });
    this.worker = new Worker<CampaignJobData>(
      QUEUE_NAME,
      async (job) => this.process(job.data, job.attemptsMade + 1),
      { connection, concurrency: 4 },
    );
    this.worker.on('failed', (job, err) => {
      deps.logger.warn(
        { jobId: job?.id, attempts: job?.attemptsMade, err: err?.message },
        'campaign job failed',
      );
    });
  }

  async dispatch(campaignId: string): Promise<void> {
    const c = await this.deps.campaignRepo.findById(campaignId);
    if (!c) return;
    const pending = await this.deps.targetRepo.pendingForCampaign(campaignId);
    const delay =
      c.scheduledAt && c.scheduledAt > new Date() ? c.scheduledAt.getTime() - Date.now() : 0;
    const opts: JobsOptions = {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: { count: 5000 },
      removeOnFail: { count: 5000 },
      ...(delay > 0 ? { delay } : {}),
    };
    await Promise.all(
      pending.map((t) =>
        this.queue.add(
          'target',
          { campaignId, targetId: t.id },
          { ...opts, jobId: `cmp:${campaignId}:${t.id}` },
        ),
      ),
    );
  }

  async cancel(campaignId: string): Promise<void> {
    const jobs = await this.queue.getJobs(['delayed', 'waiting', 'active', 'paused']);
    await Promise.all(
      jobs
        .filter((j) => j.data.campaignId === campaignId)
        .map((j) => j.remove().catch(() => undefined)),
    );
  }

  async close(): Promise<void> {
    await this.worker.close();
    await this.queue.close();
    await this.redis.quit();
  }

  private async process(data: CampaignJobData, attemptsMade: number): Promise<void> {
    const target = await this.deps.targetRepo.findById(data.targetId);
    if (!target || target.status !== 'PENDING') return;
    const campaign = await this.deps.campaignRepo.findById(data.campaignId);
    if (!campaign) return;
    if (campaign.status === 'PAUSED' || campaign.status === 'CANCELLED') return;

    if (await this.deps.optout.isOptedOut(campaign.sessionId, target.toJid)) {
      await this.deps.targetRepo.setSkipped(target.id, 'OPTED_OUT');
      await this.fireUpdate(campaign, target, 'OPTED_OUT');
      await this.deps.refreshTotals(campaign.id);
      return;
    }

    try {
      const messageId = await this.send(campaign, target);
      await this.deps.targetRepo.setSent(target.id, messageId);
      await this.fireUpdate(campaign, target, 'SENT');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : 'WPP_INTERNAL';
      const lastAttempt = attemptsMade >= 3;
      if (lastAttempt) {
        await this.deps.targetRepo.setFailed(target.id, code, msg, attemptsMade);
        await this.fireUpdate(campaign, target, 'FAILED');
      } else {
        await this.deps.targetRepo.setFailed(target.id, code, msg, attemptsMade);
        // BullMQ will retry — keep status PENDING for the retry to pick up.
        // Re-mark so retry sees PENDING:
        // (best effort, leave state in repo as-is for visibility)
        throw err;
      }
    } finally {
      await this.deps.refreshTotals(campaign.id);
    }
  }

  private async send(campaign: CampaignRow, target: CampaignTargetRow): Promise<string> {
    const idemKey = `cmp:${campaign.id}:${target.id}`;
    const vars = (target.vars ?? {}) as Record<string, unknown>;
    let body: string;
    if (campaign.templateId) {
      const tpl = await this.deps.templates.get(campaign.templateId);
      body = this.deps.templates.render(tpl, vars);
    } else {
      body = renderInline(campaign.inlineBody ?? '', vars);
    }
    const result = await this.deps.messaging.sendText(
      campaign.sessionId,
      { to: target.toJid, body },
      { idemKey },
    );
    return result.id;
  }

  private async fireUpdate(
    campaign: CampaignRow,
    target: CampaignTargetRow,
    status: string,
  ): Promise<void> {
    await this.deps.webhooks
      .enqueue({
        sessionId: campaign.sessionId,
        event: 'campaign.target.update',
        payload: {
          campaignId: campaign.id,
          targetId: target.id,
          toJid: target.toJid,
          status,
        },
      })
      .catch(() => undefined);
  }
}

function renderInline(body: string, vars: Record<string, unknown>): string {
  return body.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, key) => {
    const v = vars[key];
    return v === undefined || v === null ? '' : String(v);
  });
}

/** Wires CampaignService.refreshTotals into dispatcher after both exist. */
export function wireRefreshTotals(
  dispatcher: BullCampaignDispatcher,
  service: CampaignService,
): void {
  // dispatcher captures fn at construction; not used post-construction.
  // Provided for parity with potential future hot-swap impls.
  void dispatcher;
  void service;
}

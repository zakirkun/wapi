import { AppError } from '../core/errors.js';
import type {
  CampaignRow,
  CampaignStatus,
  CampaignTargetRow,
  ICampaignRepo,
  ICampaignTargetRepo,
} from '../core/ports/v2-repos.js';
import type { IWebhookQueue } from '../core/ports/webhook-queue.js';
import type { TemplateService } from './template.service.js';

export interface ICampaignDispatcher {
  /** Fan out one job per pending target. */
  dispatch(campaignId: string): Promise<void>;
  /** Cancel pending jobs for a campaign. Used by pause/cancel. */
  cancel(campaignId: string): Promise<void>;
}

export interface CampaignCreateInput {
  sessionId: string;
  name: string;
  templateId?: string | null;
  inlineBody?: string | null;
  inlineType?: CampaignRow['inlineType'];
  scheduledAt?: Date | null;
  createdBy?: string | null;
  targets?: Array<{ toJid: string; vars?: Record<string, unknown> }>;
}

export class CampaignService {
  constructor(
    private readonly repo: ICampaignRepo,
    private readonly targetRepo: ICampaignTargetRepo,
    private readonly templates: TemplateService,
    private readonly dispatcher: ICampaignDispatcher,
    private readonly webhooks: IWebhookQueue,
  ) {}

  async create(input: CampaignCreateInput): Promise<CampaignRow> {
    if (!input.templateId && !input.inlineBody) {
      throw AppError.validation('templateId or inlineBody required');
    }
    if (input.templateId) {
      // Validate template exists and matches session
      const tpl = await this.templates.get(input.templateId);
      if (tpl.sessionId !== input.sessionId) {
        throw AppError.validation('template belongs to different session');
      }
    }
    const campaign = await this.repo.create({
      sessionId: input.sessionId,
      name: input.name,
      templateId: input.templateId ?? null,
      inlineBody: input.inlineBody ?? null,
      inlineType: input.inlineType ?? null,
      scheduledAt: input.scheduledAt ?? null,
      createdBy: input.createdBy ?? null,
    });
    if (input.targets?.length) {
      await this.targetRepo.bulkCreate(campaign.id, input.targets);
    }
    return campaign;
  }

  list(sessionId: string, status?: CampaignStatus): Promise<CampaignRow[]> {
    return this.repo.list(sessionId, status);
  }

  async get(id: string): Promise<{ campaign: CampaignRow; totals: Record<string, number> }> {
    const campaign = await this.requireCampaign(id);
    const totals = await this.repo.computeTotals(id);
    return { campaign, totals };
  }

  async addTargets(
    id: string,
    items: Array<{ toJid: string; vars?: Record<string, unknown> }>,
  ): Promise<CampaignTargetRow[]> {
    const c = await this.requireCampaign(id);
    if (c.status !== 'DRAFT' && c.status !== 'SCHEDULED' && c.status !== 'PAUSED') {
      throw new AppError({
        code: 'CAMPAIGN_INVALID_STATE',
        status: 409,
        message: `cannot add targets while ${c.status}`,
      });
    }
    return this.targetRepo.bulkCreate(id, items);
  }

  listTargets(
    id: string,
    opts: { status?: CampaignTargetRow['status']; limit?: number; offset?: number },
  ): Promise<CampaignTargetRow[]> {
    return this.targetRepo.list(id, opts);
  }

  async getTarget(id: string): Promise<CampaignTargetRow> {
    const row = await this.targetRepo.findById(id);
    if (!row) throw AppError.notFound('campaign target not found');
    return row;
  }

  async deleteTarget(targetId: string): Promise<void> {
    const row = await this.getTarget(targetId);
    if (row.status !== 'PENDING') {
      throw new AppError({
        code: 'CAMPAIGN_INVALID_STATE',
        status: 409,
        message: 'cannot delete non-pending target',
      });
    }
    await this.targetRepo.delete(targetId);
  }

  async start(id: string): Promise<void> {
    const c = await this.requireCampaign(id);
    if (c.status !== 'DRAFT' && c.status !== 'PAUSED' && c.status !== 'SCHEDULED') {
      throw new AppError({
        code: 'CAMPAIGN_INVALID_STATE',
        status: 409,
        message: `cannot start while ${c.status}`,
      });
    }
    const next: CampaignStatus = c.scheduledAt && c.scheduledAt > new Date() ? 'SCHEDULED' : 'RUNNING';
    await this.repo.setStatus(id, next, { startedAt: new Date() });
    await this.dispatcher.dispatch(id);
    await this.webhooks
      .enqueue({ sessionId: c.sessionId, event: 'campaign.started', payload: { campaignId: id } })
      .catch(() => undefined);
  }

  async pause(id: string): Promise<void> {
    const c = await this.requireCampaign(id);
    if (c.status !== 'RUNNING' && c.status !== 'SCHEDULED') {
      throw new AppError({
        code: 'CAMPAIGN_INVALID_STATE',
        status: 409,
        message: `cannot pause while ${c.status}`,
      });
    }
    await this.dispatcher.cancel(id);
    await this.repo.setStatus(id, 'PAUSED');
  }

  async resume(id: string): Promise<void> {
    const c = await this.requireCampaign(id);
    if (c.status !== 'PAUSED') {
      throw new AppError({
        code: 'CAMPAIGN_INVALID_STATE',
        status: 409,
        message: `cannot resume while ${c.status}`,
      });
    }
    await this.repo.setStatus(id, 'RUNNING');
    await this.dispatcher.dispatch(id);
  }

  async cancel(id: string): Promise<void> {
    const c = await this.requireCampaign(id);
    if (c.status === 'COMPLETED' || c.status === 'CANCELLED') return;
    await this.dispatcher.cancel(id);
    await this.repo.setStatus(id, 'CANCELLED', { completedAt: new Date() });
  }

  async refreshTotals(id: string): Promise<Record<string, number>> {
    const totals = await this.repo.computeTotals(id);
    const c = await this.repo.findById(id);
    if (!c) return totals;
    const pending = totals.PENDING ?? 0;
    const sent = totals.SENT ?? 0;
    const failed = totals.FAILED ?? 0;
    const skipped = (totals.SKIPPED ?? 0) + (totals.OPTED_OUT ?? 0);
    if (
      pending === 0 &&
      (c.status === 'RUNNING' || c.status === 'SCHEDULED') &&
      sent + failed + skipped > 0
    ) {
      await this.repo.setStatus(id, 'COMPLETED', { completedAt: new Date(), totals });
      await this.webhooks
        .enqueue({
          sessionId: c.sessionId,
          event: 'campaign.completed',
          payload: { campaignId: id, totals },
        })
        .catch(() => undefined);
    } else {
      await this.repo.update(id, { totals });
    }
    return totals;
  }

  private async requireCampaign(id: string): Promise<CampaignRow> {
    const c = await this.repo.findById(id);
    if (!c) throw new AppError({ code: 'CAMPAIGN_NOT_FOUND', status: 404, message: 'campaign not found' });
    return c;
  }
}

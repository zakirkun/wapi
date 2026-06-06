import { describe, expect, it } from 'vitest';
import { CampaignService } from '../../src/services/campaign.service.js';
import type {
  CampaignRow,
  CampaignStatus,
  CampaignTargetRow,
  CampaignTargetStatus,
  ICampaignRepo,
  ICampaignTargetRepo,
} from '../../src/core/ports/v2-repos.js';
import { TemplateService } from '../../src/services/template.service.js';
import type { ITemplateRepo, TemplateRow } from '../../src/core/ports/v2-repos.js';
import type {
  EnqueueInput,
  IWebhookQueue,
} from '../../src/core/ports/webhook-queue.js';

class FakeCampaignRepo implements ICampaignRepo {
  rows: CampaignRow[] = [];
  private next = 1;
  async create(input: {
    sessionId: string;
    name: string;
    templateId?: string | null;
    inlineBody?: string | null;
    inlineType?: CampaignRow['inlineType'];
    scheduledAt?: Date | null;
    createdBy?: string | null;
  }): Promise<CampaignRow> {
    const row: CampaignRow = {
      id: `c${this.next++}`,
      sessionId: input.sessionId,
      name: input.name,
      templateId: input.templateId ?? null,
      inlineBody: input.inlineBody ?? null,
      inlineType: input.inlineType ?? null,
      status: 'DRAFT',
      scheduledAt: input.scheduledAt ?? null,
      startedAt: null,
      completedAt: null,
      totals: null,
      createdBy: input.createdBy ?? null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.rows.push(row);
    return row;
  }
  async findById(id: string): Promise<CampaignRow | null> {
    return this.rows.find((r) => r.id === id) ?? null;
  }
  async list(sessionId: string, status?: CampaignStatus): Promise<CampaignRow[]> {
    return this.rows.filter((r) => r.sessionId === sessionId && (!status || r.status === status));
  }
  async update(id: string, patch: Partial<CampaignRow>): Promise<void> {
    const r = this.rows.find((x) => x.id === id);
    if (r) Object.assign(r, patch);
  }
  async setStatus(id: string, status: CampaignStatus, extra: Partial<CampaignRow> = {}): Promise<void> {
    const r = this.rows.find((x) => x.id === id);
    if (r) {
      r.status = status;
      Object.assign(r, extra);
    }
  }
  async computeTotals(id: string): Promise<Record<string, number>> {
    void id;
    return {};
  }
}

class FakeTargetRepo implements ICampaignTargetRepo {
  rows: CampaignTargetRow[] = [];
  private next = 1;
  async bulkCreate(
    campaignId: string,
    items: Array<{ toJid: string; vars?: Record<string, unknown> }>,
  ): Promise<CampaignTargetRow[]> {
    const created = items.map((i) => ({
      id: `t${this.next++}`,
      campaignId,
      toJid: i.toJid,
      vars: i.vars ?? null,
      status: 'PENDING' as CampaignTargetStatus,
      attempts: 0,
      messageId: null,
      errorCode: null,
      errorMsg: null,
      sentAt: null,
    }));
    this.rows.push(...created);
    return created;
  }
  async list(campaignId: string): Promise<CampaignTargetRow[]> {
    return this.rows.filter((r) => r.campaignId === campaignId);
  }
  async findById(id: string): Promise<CampaignTargetRow | null> {
    return this.rows.find((r) => r.id === id) ?? null;
  }
  async setSent(id: string, messageId: string): Promise<void> {
    const r = this.rows.find((x) => x.id === id);
    if (r) {
      r.status = 'SENT';
      r.messageId = messageId;
      r.sentAt = new Date();
    }
  }
  async setFailed(id: string, code: string, msg: string, attempts: number): Promise<void> {
    const r = this.rows.find((x) => x.id === id);
    if (r) {
      r.status = 'FAILED';
      r.errorCode = code;
      r.errorMsg = msg;
      r.attempts = attempts;
    }
  }
  async setSkipped(id: string, reason: 'OPTED_OUT' | 'SKIPPED'): Promise<void> {
    const r = this.rows.find((x) => x.id === id);
    if (r) r.status = reason;
  }
  async delete(id: string): Promise<void> {
    this.rows = this.rows.filter((r) => r.id !== id);
  }
  async countByStatus(campaignId: string): Promise<Record<string, number>> {
    void campaignId;
    return {};
  }
  async pendingForCampaign(campaignId: string): Promise<CampaignTargetRow[]> {
    return this.rows.filter((r) => r.campaignId === campaignId && r.status === 'PENDING');
  }
}

class FakeTemplateRepo implements ITemplateRepo {
  rows: TemplateRow[] = [];
  async create(input: Omit<TemplateRow, 'id' | 'createdAt' | 'updatedAt'>): Promise<TemplateRow> {
    const r: TemplateRow = { ...input, id: 'tpl1', createdAt: new Date(), updatedAt: new Date() };
    this.rows.push(r);
    return r;
  }
  async findById(id: string): Promise<TemplateRow | null> {
    return this.rows.find((r) => r.id === id) ?? null;
  }
  async findByName(): Promise<TemplateRow | null> {
    return null;
  }
  async list(): Promise<TemplateRow[]> {
    return this.rows;
  }
  async update(): Promise<void> {}
  async delete(): Promise<void> {}
}

class FakeWebhookQueue implements IWebhookQueue {
  enqueued: EnqueueInput[] = [];
  async enqueue(input: EnqueueInput): Promise<void> {
    this.enqueued.push(input);
  }
  async close(): Promise<void> {}
}

class FakeDispatcher {
  dispatched: string[] = [];
  cancelled: string[] = [];
  async dispatch(id: string): Promise<void> {
    this.dispatched.push(id);
  }
  async cancel(id: string): Promise<void> {
    this.cancelled.push(id);
  }
}

describe('CampaignService', () => {
  function build() {
    const campaignRepo = new FakeCampaignRepo();
    const targetRepo = new FakeTargetRepo();
    const templates = new TemplateService(new FakeTemplateRepo());
    const dispatcher = new FakeDispatcher();
    const wq = new FakeWebhookQueue();
    const svc = new CampaignService(campaignRepo, targetRepo, templates, dispatcher, wq);
    return { svc, campaignRepo, targetRepo, dispatcher, wq };
  }

  it('rejects create without template or inline body', async () => {
    const { svc } = build();
    await expect(
      svc.create({ sessionId: 's1', name: 'c' } as Parameters<typeof svc.create>[0]),
    ).rejects.toThrow(/templateId or inlineBody required/);
  });

  it('starts and dispatches', async () => {
    const { svc, dispatcher, wq } = build();
    const c = await svc.create({
      sessionId: 's1',
      name: 'c',
      inlineBody: 'hi',
      inlineType: 'TEXT',
      targets: [{ toJid: '111@c.us' }],
    });
    await svc.start(c.id);
    expect(dispatcher.dispatched).toEqual([c.id]);
    expect(wq.enqueued.find((e) => e.event === 'campaign.started')).toBeDefined();
  });

  it('pauses and resumes', async () => {
    const { svc, dispatcher } = build();
    const c = await svc.create({ sessionId: 's1', name: 'c', inlineBody: 'hi' });
    await svc.start(c.id);
    await svc.pause(c.id);
    expect(dispatcher.cancelled).toContain(c.id);
    await svc.resume(c.id);
    expect(dispatcher.dispatched.filter((x) => x === c.id).length).toBe(2);
  });

  it('rejects pause on non-running campaign', async () => {
    const { svc } = build();
    const c = await svc.create({ sessionId: 's1', name: 'c', inlineBody: 'hi' });
    await expect(svc.pause(c.id)).rejects.toThrow(/cannot pause while DRAFT/);
  });
});

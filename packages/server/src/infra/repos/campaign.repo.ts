import type { Campaign, PrismaClient } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type {
  CampaignRow,
  CampaignStatus,
  ICampaignRepo,
} from '../../core/ports/v2-repos.js';
import type { MsgType } from '../../core/domain/index.js';

function toRow(c: Campaign): CampaignRow {
  return {
    id: c.id,
    sessionId: c.sessionId,
    name: c.name,
    templateId: c.templateId,
    inlineBody: c.inlineBody,
    inlineType: (c.inlineType as MsgType | null) ?? null,
    status: c.status as CampaignStatus,
    scheduledAt: c.scheduledAt,
    startedAt: c.startedAt,
    completedAt: c.completedAt,
    totals: (c.totals ?? null) as Record<string, number> | null,
    createdBy: c.createdBy,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

export class PrismaCampaignRepo implements ICampaignRepo {
  constructor(private readonly db: PrismaClient) {}

  async create(input: {
    sessionId: string;
    name: string;
    templateId?: string | null;
    inlineBody?: string | null;
    inlineType?: MsgType | null;
    scheduledAt?: Date | null;
    createdBy?: string | null;
  }): Promise<CampaignRow> {
    const row = await this.db.campaign.create({
      data: {
        sessionId: input.sessionId,
        name: input.name,
        templateId: input.templateId ?? null,
        inlineBody: input.inlineBody ?? null,
        inlineType: input.inlineType ?? null,
        scheduledAt: input.scheduledAt ?? null,
        createdBy: input.createdBy ?? null,
      },
    });
    return toRow(row);
  }

  async findById(id: string): Promise<CampaignRow | null> {
    const row = await this.db.campaign.findUnique({ where: { id } });
    return row ? toRow(row) : null;
  }

  async list(sessionId: string, status?: CampaignStatus): Promise<CampaignRow[]> {
    const rows = await this.db.campaign.findMany({
      where: { sessionId, ...(status ? { status } : {}) },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toRow);
  }

  async update(id: string, patch: Partial<CampaignRow>): Promise<void> {
    await this.db.campaign.update({
      where: { id },
      data: {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.templateId !== undefined ? { templateId: patch.templateId } : {}),
        ...(patch.inlineBody !== undefined ? { inlineBody: patch.inlineBody } : {}),
        ...(patch.inlineType !== undefined ? { inlineType: patch.inlineType } : {}),
        ...(patch.scheduledAt !== undefined ? { scheduledAt: patch.scheduledAt } : {}),
        ...(patch.totals !== undefined
          ? {
              totals:
                patch.totals === null
                  ? Prisma.JsonNull
                  : (patch.totals as unknown as Prisma.InputJsonValue),
            }
          : {}),
      },
    });
  }

  async setStatus(
    id: string,
    status: CampaignStatus,
    extra: Partial<CampaignRow> = {},
  ): Promise<void> {
    await this.db.campaign.update({
      where: { id },
      data: {
        status,
        ...(extra.startedAt !== undefined ? { startedAt: extra.startedAt } : {}),
        ...(extra.completedAt !== undefined ? { completedAt: extra.completedAt } : {}),
        ...(extra.totals !== undefined
          ? {
              totals:
                extra.totals === null
                  ? Prisma.JsonNull
                  : (extra.totals as unknown as Prisma.InputJsonValue),
            }
          : {}),
      },
    });
  }

  async computeTotals(id: string): Promise<Record<string, number>> {
    const rows = await this.db.campaignTarget.groupBy({
      by: ['status'],
      where: { campaignId: id },
      _count: { _all: true },
    });
    const out: Record<string, number> = {};
    for (const r of rows) out[r.status] = r._count._all;
    return out;
  }
}

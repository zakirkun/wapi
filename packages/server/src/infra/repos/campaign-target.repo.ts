import type { CampaignTarget, PrismaClient } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type {
  CampaignTargetRow,
  CampaignTargetStatus,
  ICampaignTargetRepo,
} from '../../core/ports/v2-repos.js';

function toRow(t: CampaignTarget): CampaignTargetRow {
  return {
    id: t.id,
    campaignId: t.campaignId,
    toJid: t.toJid,
    vars: (t.vars ?? null) as Record<string, unknown> | null,
    status: t.status as CampaignTargetStatus,
    attempts: t.attempts,
    messageId: t.messageId,
    errorCode: t.errorCode,
    errorMsg: t.errorMsg,
    sentAt: t.sentAt,
  };
}

export class PrismaCampaignTargetRepo implements ICampaignTargetRepo {
  constructor(private readonly db: PrismaClient) {}

  async bulkCreate(
    campaignId: string,
    items: Array<{ toJid: string; vars?: Record<string, unknown> }>,
  ): Promise<CampaignTargetRow[]> {
    const created: CampaignTargetRow[] = [];
    // createMany doesn't return rows; loop create for ids.
    for (const item of items) {
      try {
        const row = await this.db.campaignTarget.create({
          data: {
            campaignId,
            toJid: item.toJid,
            vars:
              item.vars === undefined
                ? Prisma.JsonNull
                : (item.vars as Prisma.InputJsonValue),
          },
        });
        created.push(toRow(row));
      } catch (err) {
        // unique violation → skip silently (already added)
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          continue;
        }
        throw err;
      }
    }
    return created;
  }

  async list(
    campaignId: string,
    opts: { status?: CampaignTargetStatus; limit?: number; offset?: number } = {},
  ): Promise<CampaignTargetRow[]> {
    const rows = await this.db.campaignTarget.findMany({
      where: { campaignId, ...(opts.status ? { status: opts.status } : {}) },
      take: opts.limit ?? 200,
      skip: opts.offset ?? 0,
      orderBy: { id: 'asc' },
    });
    return rows.map(toRow);
  }

  async findById(id: string): Promise<CampaignTargetRow | null> {
    const row = await this.db.campaignTarget.findUnique({ where: { id } });
    return row ? toRow(row) : null;
  }

  async setSent(id: string, messageId: string): Promise<void> {
    await this.db.campaignTarget.update({
      where: { id },
      data: { status: 'SENT', messageId, sentAt: new Date() },
    });
  }

  async setFailed(id: string, code: string, msg: string, attempts: number): Promise<void> {
    await this.db.campaignTarget.update({
      where: { id },
      data: { status: 'FAILED', errorCode: code, errorMsg: msg, attempts },
    });
  }

  async setSkipped(id: string, reason: 'OPTED_OUT' | 'SKIPPED'): Promise<void> {
    await this.db.campaignTarget.update({ where: { id }, data: { status: reason } });
  }

  async delete(id: string): Promise<void> {
    await this.db.campaignTarget.delete({ where: { id } });
  }

  async countByStatus(campaignId: string): Promise<Record<string, number>> {
    const rows = await this.db.campaignTarget.groupBy({
      by: ['status'],
      where: { campaignId },
      _count: { _all: true },
    });
    const out: Record<string, number> = {};
    for (const r of rows) out[r.status] = r._count._all;
    return out;
  }

  async pendingForCampaign(campaignId: string): Promise<CampaignTargetRow[]> {
    const rows = await this.db.campaignTarget.findMany({
      where: { campaignId, status: 'PENDING' },
    });
    return rows.map(toRow);
  }
}

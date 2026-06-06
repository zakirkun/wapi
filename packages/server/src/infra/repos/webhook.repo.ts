import type { PrismaClient, Webhook } from '@prisma/client';
import type { IWebhookRepo, WebhookRow } from '../../core/ports/repos.js';
import type { WebhookStatus } from '../../core/domain/index.js';

function toRow(w: Webhook): WebhookRow {
  return {
    id: w.id,
    sessionId: w.sessionId,
    url: w.url,
    secret: w.secret,
    events: w.events,
    status: w.status as WebhookStatus,
    createdAt: w.createdAt,
  };
}

export class PrismaWebhookRepo implements IWebhookRepo {
  constructor(private readonly db: PrismaClient) {}

  async create(input: {
    sessionId: string;
    url: string;
    secret: string;
    events: string[];
  }): Promise<WebhookRow> {
    const row = await this.db.webhook.create({ data: input });
    return toRow(row);
  }

  async list(sessionId: string): Promise<WebhookRow[]> {
    const rows = await this.db.webhook.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toRow);
  }

  async findById(id: string): Promise<WebhookRow | null> {
    const row = await this.db.webhook.findUnique({ where: { id } });
    return row ? toRow(row) : null;
  }

  async findActiveForEvent(sessionId: string, event: string): Promise<WebhookRow[]> {
    const rows = await this.db.webhook.findMany({
      where: { sessionId, status: 'ACTIVE', events: { has: event } },
    });
    return rows.map(toRow);
  }

  async update(
    id: string,
    patch: Partial<Pick<WebhookRow, 'url' | 'events' | 'status'>>,
  ): Promise<void> {
    await this.db.webhook.update({ where: { id }, data: patch });
  }

  async delete(id: string): Promise<void> {
    await this.db.webhook.delete({ where: { id } });
  }
}

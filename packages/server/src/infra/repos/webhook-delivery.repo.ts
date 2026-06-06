import type { PrismaClient, WebhookDelivery } from '@prisma/client';
import type { DeliveryRow, IWebhookDeliveryRepo } from '../../core/ports/repos.js';
import type { DeliveryStatus } from '../../core/domain/index.js';

function toRow(d: WebhookDelivery): DeliveryRow {
  return {
    id: d.id,
    webhookId: d.webhookId,
    event: d.event,
    payload: d.payload as Record<string, unknown>,
    status: d.status as DeliveryStatus,
    attempts: d.attempts,
    lastError: d.lastError,
    responseCode: d.responseCode,
    nextAttemptAt: d.nextAttemptAt,
    deliveredAt: d.deliveredAt,
    createdAt: d.createdAt,
  };
}

export class PrismaWebhookDeliveryRepo implements IWebhookDeliveryRepo {
  constructor(private readonly db: PrismaClient) {}

  async create(input: {
    webhookId: string;
    event: string;
    payload: Record<string, unknown>;
  }): Promise<DeliveryRow> {
    const row = await this.db.webhookDelivery.create({
      data: {
        webhookId: input.webhookId,
        event: input.event,
        payload: input.payload as object,
      },
    });
    return toRow(row);
  }

  async markSuccess(id: string, responseCode: number): Promise<void> {
    await this.db.webhookDelivery.update({
      where: { id },
      data: { status: 'SUCCESS', responseCode, deliveredAt: new Date() },
    });
  }

  async markFailed(
    id: string,
    attempts: number,
    error: string,
    nextAttemptAt: Date | null,
  ): Promise<void> {
    await this.db.webhookDelivery.update({
      where: { id },
      data: { status: 'FAILED', attempts, lastError: error, nextAttemptAt },
    });
  }

  async markDead(id: string, error: string): Promise<void> {
    await this.db.webhookDelivery.update({
      where: { id },
      data: { status: 'DEAD', lastError: error },
    });
  }

  async listForWebhook(webhookId: string, limit: number): Promise<DeliveryRow[]> {
    const rows = await this.db.webhookDelivery.findMany({
      where: { webhookId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map(toRow);
  }

  async findById(id: string): Promise<DeliveryRow | null> {
    const row = await this.db.webhookDelivery.findUnique({ where: { id } });
    return row ? toRow(row) : null;
  }
}

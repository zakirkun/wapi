import type { PrismaClient } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type { IOrderRepo } from '../../core/ports/repos.js';

export class PrismaOrderRepo implements IOrderRepo {
  constructor(private readonly db: PrismaClient) {}

  async upsert(input: {
    sessionId: string;
    waOrderId: string;
    chatJid: string;
    total?: number | null;
    currency?: string | null;
    status?: string | null;
    items?: Record<string, unknown>;
  }): Promise<void> {
    await this.db.order.upsert({
      where: {
        sessionId_waOrderId: { sessionId: input.sessionId, waOrderId: input.waOrderId },
      },
      create: {
        sessionId: input.sessionId,
        waOrderId: input.waOrderId,
        chatJid: input.chatJid,
        total: input.total ?? null,
        currency: input.currency ?? null,
        status: input.status ?? null,
        items:
          input.items === undefined
            ? Prisma.JsonNull
            : (input.items as Prisma.InputJsonValue),
      },
      update: {
        chatJid: input.chatJid,
        ...(input.total !== undefined ? { total: input.total } : {}),
        ...(input.currency !== undefined ? { currency: input.currency } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.items !== undefined ? { items: input.items as Prisma.InputJsonValue } : {}),
      },
    });
  }

  async list(sessionId: string): Promise<Array<Record<string, unknown>>> {
    return this.db.order.findMany({ where: { sessionId }, orderBy: { createdAt: 'desc' } });
  }
}

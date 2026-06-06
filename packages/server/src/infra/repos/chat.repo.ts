import type { PrismaClient } from '@prisma/client';
import type { IChatRepo } from '../../core/ports/repos.js';

export class PrismaChatRepo implements IChatRepo {
  constructor(private readonly db: PrismaClient) {}

  async upsert(input: {
    sessionId: string;
    jid: string;
    name?: string | null;
    isGroup?: boolean;
    lastMsgAt?: Date;
  }): Promise<void> {
    await this.db.chat.upsert({
      where: { sessionId_jid: { sessionId: input.sessionId, jid: input.jid } },
      create: {
        sessionId: input.sessionId,
        jid: input.jid,
        name: input.name ?? null,
        isGroup: input.isGroup ?? input.jid.endsWith('@g.us'),
        lastMsgAt: input.lastMsgAt ?? null,
      },
      update: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.isGroup !== undefined ? { isGroup: input.isGroup } : {}),
        ...(input.lastMsgAt ? { lastMsgAt: input.lastMsgAt } : {}),
      },
    });
  }

  async list(
    sessionId: string,
  ): Promise<Array<{ sessionId: string; jid: string; name: string | null }>> {
    const rows = await this.db.chat.findMany({
      where: { sessionId },
      orderBy: { lastMsgAt: 'desc' },
      select: { sessionId: true, jid: true, name: true },
    });
    return rows;
  }

  async get(sessionId: string, jid: string): Promise<unknown | null> {
    return this.db.chat.findUnique({ where: { sessionId_jid: { sessionId, jid } } });
  }

  async setFlags(
    sessionId: string,
    jid: string,
    patch: Partial<{ archived: boolean; pinned: boolean; muted: boolean; unreadCount: number }>,
  ): Promise<void> {
    await this.db.chat.update({
      where: { sessionId_jid: { sessionId, jid } },
      data: patch,
    });
  }

  async delete(sessionId: string, jid: string): Promise<void> {
    await this.db.chat.delete({ where: { sessionId_jid: { sessionId, jid } } }).catch(() => undefined);
  }
}

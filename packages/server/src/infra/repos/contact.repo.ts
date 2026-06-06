import type { PrismaClient } from '@prisma/client';
import type { IContactRepo } from '../../core/ports/repos.js';

export class PrismaContactRepo implements IContactRepo {
  constructor(private readonly db: PrismaClient) {}

  async upsert(input: {
    sessionId: string;
    jid: string;
    pushName?: string | null;
    isMyContact?: boolean;
    isBusiness?: boolean;
    picUrl?: string | null;
  }): Promise<void> {
    await this.db.contact.upsert({
      where: { sessionId_jid: { sessionId: input.sessionId, jid: input.jid } },
      create: {
        sessionId: input.sessionId,
        jid: input.jid,
        pushName: input.pushName ?? null,
        isMyContact: input.isMyContact ?? false,
        isBusiness: input.isBusiness ?? false,
        picUrl: input.picUrl ?? null,
      },
      update: {
        ...(input.pushName !== undefined ? { pushName: input.pushName } : {}),
        ...(input.isMyContact !== undefined ? { isMyContact: input.isMyContact } : {}),
        ...(input.isBusiness !== undefined ? { isBusiness: input.isBusiness } : {}),
        ...(input.picUrl !== undefined ? { picUrl: input.picUrl } : {}),
      },
    });
  }
}

import type { PrismaClient } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type { IGroupRepo } from '../../core/ports/repos.js';

export class PrismaGroupRepo implements IGroupRepo {
  constructor(private readonly db: PrismaClient) {}

  async upsert(input: {
    sessionId: string;
    jid: string;
    subject?: string | null;
    description?: string | null;
    ownerJid?: string | null;
    participants?: Record<string, unknown>;
    inviteCode?: string | null;
  }): Promise<void> {
    await this.db.group.upsert({
      where: { sessionId_jid: { sessionId: input.sessionId, jid: input.jid } },
      create: {
        sessionId: input.sessionId,
        jid: input.jid,
        subject: input.subject ?? null,
        description: input.description ?? null,
        ownerJid: input.ownerJid ?? null,
        participants:
          input.participants === undefined
            ? Prisma.JsonNull
            : (input.participants as Prisma.InputJsonValue),
        inviteCode: input.inviteCode ?? null,
      },
      update: {
        ...(input.subject !== undefined ? { subject: input.subject } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.ownerJid !== undefined ? { ownerJid: input.ownerJid } : {}),
        ...(input.participants !== undefined
          ? { participants: input.participants as Prisma.InputJsonValue }
          : {}),
        ...(input.inviteCode !== undefined ? { inviteCode: input.inviteCode } : {}),
      },
    });
  }

  async get(sessionId: string, jid: string): Promise<unknown | null> {
    return this.db.group.findUnique({ where: { sessionId_jid: { sessionId, jid } } });
  }
}

import type { Community, PrismaClient } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type { CommunityRow, ICommunityRepo } from '../../core/ports/v2-repos.js';

function toRow(c: Community): CommunityRow {
  return {
    sessionId: c.sessionId,
    jid: c.jid,
    subject: c.subject,
    description: c.description,
    ownerJid: c.ownerJid,
    linkedGroups: (c.linkedGroups as string[] | null) ?? null,
    meta: (c.meta ?? null) as Record<string, unknown> | null,
    updatedAt: c.updatedAt,
  };
}

export class PrismaCommunityRepo implements ICommunityRepo {
  constructor(private readonly db: PrismaClient) {}

  async upsert(input: Partial<CommunityRow> & { sessionId: string; jid: string }): Promise<void> {
    const linked =
      input.linkedGroups === undefined
        ? undefined
        : input.linkedGroups === null
          ? Prisma.JsonNull
          : (input.linkedGroups as unknown as Prisma.InputJsonValue);
    const meta =
      input.meta === undefined
        ? undefined
        : input.meta === null
          ? Prisma.JsonNull
          : (input.meta as Prisma.InputJsonValue);
    await this.db.community.upsert({
      where: { sessionId_jid: { sessionId: input.sessionId, jid: input.jid } },
      create: {
        sessionId: input.sessionId,
        jid: input.jid,
        subject: input.subject ?? null,
        description: input.description ?? null,
        ownerJid: input.ownerJid ?? null,
        linkedGroups: linked === undefined ? Prisma.JsonNull : linked,
        meta: meta === undefined ? Prisma.JsonNull : meta,
      },
      update: {
        ...(input.subject !== undefined ? { subject: input.subject } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.ownerJid !== undefined ? { ownerJid: input.ownerJid } : {}),
        ...(linked !== undefined ? { linkedGroups: linked } : {}),
        ...(meta !== undefined ? { meta } : {}),
      },
    });
  }

  async list(sessionId: string): Promise<CommunityRow[]> {
    const rows = await this.db.community.findMany({ where: { sessionId } });
    return rows.map(toRow);
  }

  async get(sessionId: string, jid: string): Promise<CommunityRow | null> {
    const row = await this.db.community.findUnique({
      where: { sessionId_jid: { sessionId, jid } },
    });
    return row ? toRow(row) : null;
  }
}

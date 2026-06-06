import type { Newsletter, PrismaClient } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type { INewsletterRepo, NewsletterRow } from '../../core/ports/v2-repos.js';

function toRow(n: Newsletter): NewsletterRow {
  return {
    sessionId: n.sessionId,
    jid: n.jid,
    name: n.name,
    description: n.description,
    pictureUrl: n.pictureUrl,
    inviteCode: n.inviteCode,
    isOwner: n.isOwner,
    followersCount: n.followersCount,
    meta: (n.meta ?? null) as Record<string, unknown> | null,
    updatedAt: n.updatedAt,
  };
}

export class PrismaNewsletterRepo implements INewsletterRepo {
  constructor(private readonly db: PrismaClient) {}

  async upsert(input: Partial<NewsletterRow> & { sessionId: string; jid: string }): Promise<void> {
    const meta =
      input.meta === undefined
        ? undefined
        : input.meta === null
          ? Prisma.JsonNull
          : (input.meta as Prisma.InputJsonValue);
    await this.db.newsletter.upsert({
      where: { sessionId_jid: { sessionId: input.sessionId, jid: input.jid } },
      create: {
        sessionId: input.sessionId,
        jid: input.jid,
        name: input.name ?? null,
        description: input.description ?? null,
        pictureUrl: input.pictureUrl ?? null,
        inviteCode: input.inviteCode ?? null,
        isOwner: input.isOwner ?? false,
        followersCount: input.followersCount ?? null,
        meta: meta === undefined ? Prisma.JsonNull : meta,
      },
      update: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.pictureUrl !== undefined ? { pictureUrl: input.pictureUrl } : {}),
        ...(input.inviteCode !== undefined ? { inviteCode: input.inviteCode } : {}),
        ...(input.isOwner !== undefined ? { isOwner: input.isOwner } : {}),
        ...(input.followersCount !== undefined ? { followersCount: input.followersCount } : {}),
        ...(meta !== undefined ? { meta } : {}),
      },
    });
  }

  async list(sessionId: string): Promise<NewsletterRow[]> {
    const rows = await this.db.newsletter.findMany({ where: { sessionId } });
    return rows.map(toRow);
  }

  async get(sessionId: string, jid: string): Promise<NewsletterRow | null> {
    const row = await this.db.newsletter.findUnique({
      where: { sessionId_jid: { sessionId, jid } },
    });
    return row ? toRow(row) : null;
  }

  async delete(sessionId: string, jid: string): Promise<void> {
    await this.db.newsletter
      .delete({ where: { sessionId_jid: { sessionId, jid } } })
      .catch(() => undefined);
  }
}

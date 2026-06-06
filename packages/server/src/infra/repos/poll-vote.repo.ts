import type { PollVote, PrismaClient } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type { IPollVoteRepo, PollVoteRow } from '../../core/ports/v2-repos.js';

function toRow(v: PollVote): PollVoteRow {
  return {
    id: v.id,
    sessionId: v.sessionId,
    pollWaId: v.pollWaId,
    voterJid: v.voterJid,
    selectedIds: (v.selectedIds as string[]) ?? [],
    votedAt: v.votedAt,
    createdAt: v.createdAt,
  };
}

export class PrismaPollVoteRepo implements IPollVoteRepo {
  constructor(private readonly db: PrismaClient) {}

  async upsert(input: Omit<PollVoteRow, 'id' | 'createdAt'>): Promise<void> {
    await this.db.pollVote.upsert({
      where: {
        sessionId_pollWaId_voterJid: {
          sessionId: input.sessionId,
          pollWaId: input.pollWaId,
          voterJid: input.voterJid,
        },
      },
      create: {
        sessionId: input.sessionId,
        pollWaId: input.pollWaId,
        voterJid: input.voterJid,
        selectedIds: input.selectedIds as unknown as Prisma.InputJsonValue,
        votedAt: input.votedAt,
      },
      update: {
        selectedIds: input.selectedIds as unknown as Prisma.InputJsonValue,
        votedAt: input.votedAt,
      },
    });
  }

  async list(sessionId: string, pollWaId: string): Promise<PollVoteRow[]> {
    const rows = await this.db.pollVote.findMany({
      where: { sessionId, pollWaId },
      orderBy: { votedAt: 'asc' },
    });
    return rows.map(toRow);
  }

  async tally(sessionId: string, pollWaId: string): Promise<Record<string, number>> {
    const rows = await this.db.pollVote.findMany({
      where: { sessionId, pollWaId },
      select: { selectedIds: true },
    });
    const out: Record<string, number> = {};
    for (const r of rows) {
      const ids = (r.selectedIds as string[]) ?? [];
      for (const id of ids) out[id] = (out[id] ?? 0) + 1;
    }
    return out;
  }
}

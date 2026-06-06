import type { PrismaClient } from '@prisma/client';
import type { IOptOutKeywordRepo } from '../../core/ports/v2-repos.js';

export class PrismaOptOutKeywordRepo implements IOptOutKeywordRepo {
  constructor(private readonly db: PrismaClient) {}

  async list(sessionId: string): Promise<Array<{ keyword: string; enabled: boolean }>> {
    const rows = await this.db.optOutKeyword.findMany({
      where: { sessionId },
      select: { keyword: true, enabled: true },
    });
    return rows;
  }

  async set(
    sessionId: string,
    keywords: Array<{ keyword: string; enabled: boolean }>,
  ): Promise<void> {
    await this.db.$transaction([
      this.db.optOutKeyword.deleteMany({ where: { sessionId } }),
      this.db.optOutKeyword.createMany({
        data: keywords.map((k) => ({
          sessionId,
          keyword: k.keyword.toLowerCase(),
          enabled: k.enabled,
        })),
        skipDuplicates: true,
      }),
    ]);
  }

  async match(sessionId: string, body: string): Promise<string | null> {
    const trimmed = body.trim().toLowerCase();
    if (!trimmed) return null;
    const rows = await this.db.optOutKeyword.findMany({
      where: { sessionId, enabled: true },
      select: { keyword: true },
    });
    for (const r of rows) {
      if (trimmed === r.keyword || trimmed.startsWith(r.keyword + ' ')) {
        return r.keyword;
      }
    }
    return null;
  }
}

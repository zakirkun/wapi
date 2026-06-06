import type { PrismaClient } from '@prisma/client';
import type { ISessionTokenRepo } from '../../core/ports/repos.js';

export class PrismaSessionTokenRepo implements ISessionTokenRepo {
  constructor(private readonly db: PrismaClient) {}

  async get(sessionId: string): Promise<unknown | null> {
    const row = await this.db.sessionToken.findUnique({ where: { sessionId } });
    return row ? row.data : null;
  }

  async set(sessionId: string, data: unknown): Promise<void> {
    await this.db.sessionToken.upsert({
      where: { sessionId },
      create: { sessionId, data: data as object },
      update: { data: data as object },
    });
  }

  async remove(sessionId: string): Promise<void> {
    await this.db.sessionToken
      .delete({ where: { sessionId } })
      .catch(() => undefined);
  }

  async list(): Promise<string[]> {
    const rows = await this.db.sessionToken.findMany({ select: { sessionId: true } });
    return rows.map((r) => r.sessionId);
  }
}

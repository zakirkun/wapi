import type { PrismaClient } from '@prisma/client';
import type { ILabelRepo } from '../../core/ports/repos.js';

export class PrismaLabelRepo implements ILabelRepo {
  constructor(private readonly db: PrismaClient) {}

  async upsertMany(
    sessionId: string,
    labels: Array<{ waLabelId: string; name: string; color?: number }>,
  ): Promise<void> {
    for (const l of labels) {
      await this.db.label.upsert({
        where: { sessionId_waLabelId: { sessionId, waLabelId: l.waLabelId } },
        create: { sessionId, waLabelId: l.waLabelId, name: l.name, color: l.color ?? null },
        update: { name: l.name, ...(l.color !== undefined ? { color: l.color } : {}) },
      });
    }
  }

  async list(
    sessionId: string,
  ): Promise<Array<{ id: string; waLabelId: string; name: string; color: number | null }>> {
    return this.db.label.findMany({
      where: { sessionId },
      select: { id: true, waLabelId: true, name: true, color: true },
    });
  }

  async delete(sessionId: string, waLabelId: string): Promise<void> {
    await this.db.label
      .delete({ where: { sessionId_waLabelId: { sessionId, waLabelId } } })
      .catch(() => undefined);
  }
}

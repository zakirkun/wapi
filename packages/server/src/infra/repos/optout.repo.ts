import type { OptOut, PrismaClient } from '@prisma/client';
import type { IOptOutRepo, OptOutRow } from '../../core/ports/v2-repos.js';

function toRow(o: OptOut): OptOutRow {
  return {
    sessionId: o.sessionId,
    jid: o.jid,
    reason: o.reason,
    source: o.source,
    createdAt: o.createdAt,
  };
}

export class PrismaOptOutRepo implements IOptOutRepo {
  constructor(private readonly db: PrismaClient) {}

  async list(sessionId: string): Promise<OptOutRow[]> {
    const rows = await this.db.optOut.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toRow);
  }

  async isOptedOut(sessionId: string, jid: string): Promise<boolean> {
    const row = await this.db.optOut.findUnique({
      where: { sessionId_jid: { sessionId, jid } },
    });
    return !!row;
  }

  async add(
    sessionId: string,
    jid: string,
    reason: string | null,
    source: string,
  ): Promise<OptOutRow> {
    const row = await this.db.optOut.upsert({
      where: { sessionId_jid: { sessionId, jid } },
      create: { sessionId, jid, reason, source },
      update: { reason, source },
    });
    return toRow(row);
  }

  async remove(sessionId: string, jid: string): Promise<void> {
    await this.db.optOut
      .delete({ where: { sessionId_jid: { sessionId, jid } } })
      .catch(() => undefined);
  }
}

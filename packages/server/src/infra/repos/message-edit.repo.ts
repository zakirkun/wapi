import type { MessageEdit, PrismaClient } from '@prisma/client';
import type { IMessageEditRepo, MessageEditRow } from '../../core/ports/v2-repos.js';

function toRow(e: MessageEdit): MessageEditRow {
  return {
    id: e.id,
    sessionId: e.sessionId,
    waId: e.waId,
    prevBody: e.prevBody,
    newBody: e.newBody,
    editedAt: e.editedAt,
    createdAt: e.createdAt,
  };
}

export class PrismaMessageEditRepo implements IMessageEditRepo {
  constructor(private readonly db: PrismaClient) {}

  async append(input: Omit<MessageEditRow, 'id' | 'createdAt'>): Promise<MessageEditRow> {
    const row = await this.db.messageEdit.create({ data: input });
    return toRow(row);
  }

  async list(sessionId: string, waId: string): Promise<MessageEditRow[]> {
    const rows = await this.db.messageEdit.findMany({
      where: { sessionId, waId },
      orderBy: { editedAt: 'asc' },
    });
    return rows.map(toRow);
  }
}

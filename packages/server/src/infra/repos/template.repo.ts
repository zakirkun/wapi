import type { PrismaClient, Template } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type { ITemplateRepo, TemplateRow } from '../../core/ports/v2-repos.js';
import type { MsgType } from '../../core/domain/index.js';

function toRow(t: Template): TemplateRow {
  return {
    id: t.id,
    sessionId: t.sessionId,
    name: t.name,
    type: t.type as MsgType,
    body: t.body,
    caption: t.caption,
    mediaRef: t.mediaRef,
    mediaMime: t.mediaMime,
    variables: t.variables,
    meta: (t.meta ?? null) as Record<string, unknown> | null,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

export class PrismaTemplateRepo implements ITemplateRepo {
  constructor(private readonly db: PrismaClient) {}

  async create(input: Omit<TemplateRow, 'id' | 'createdAt' | 'updatedAt'>): Promise<TemplateRow> {
    const row = await this.db.template.create({
      data: {
        sessionId: input.sessionId,
        name: input.name,
        type: input.type,
        body: input.body,
        caption: input.caption,
        mediaRef: input.mediaRef,
        mediaMime: input.mediaMime,
        variables: input.variables,
        meta:
          input.meta === null
            ? Prisma.JsonNull
            : (input.meta as Prisma.InputJsonValue),
      },
    });
    return toRow(row);
  }

  async findById(id: string): Promise<TemplateRow | null> {
    const row = await this.db.template.findUnique({ where: { id } });
    return row ? toRow(row) : null;
  }

  async findByName(sessionId: string, name: string): Promise<TemplateRow | null> {
    const row = await this.db.template.findUnique({
      where: { sessionId_name: { sessionId, name } },
    });
    return row ? toRow(row) : null;
  }

  async list(sessionId: string): Promise<TemplateRow[]> {
    const rows = await this.db.template.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toRow);
  }

  async update(
    id: string,
    patch: Partial<Omit<TemplateRow, 'id' | 'sessionId' | 'createdAt'>>,
  ): Promise<void> {
    await this.db.template.update({
      where: { id },
      data: {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.type !== undefined ? { type: patch.type } : {}),
        ...(patch.body !== undefined ? { body: patch.body } : {}),
        ...(patch.caption !== undefined ? { caption: patch.caption } : {}),
        ...(patch.mediaRef !== undefined ? { mediaRef: patch.mediaRef } : {}),
        ...(patch.mediaMime !== undefined ? { mediaMime: patch.mediaMime } : {}),
        ...(patch.variables !== undefined ? { variables: patch.variables } : {}),
        ...(patch.meta !== undefined
          ? {
              meta:
                patch.meta === null
                  ? Prisma.JsonNull
                  : (patch.meta as Prisma.InputJsonValue),
            }
          : {}),
      },
    });
  }

  async delete(id: string): Promise<void> {
    await this.db.template.delete({ where: { id } });
  }
}

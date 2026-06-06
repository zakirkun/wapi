import type { PrismaClient } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type { IProductRepo } from '../../core/ports/repos.js';

export class PrismaProductRepo implements IProductRepo {
  constructor(private readonly db: PrismaClient) {}

  async upsertMany(sessionId: string, products: Array<Record<string, unknown>>): Promise<void> {
    for (const p of products) {
      const waProductId = String(p.waProductId ?? p.id ?? '');
      if (!waProductId) continue;
      const data = {
        name: String(p.name ?? ''),
        description: (p.description as string | undefined) ?? null,
        price: (p.price as number | undefined) ?? null,
        currency: (p.currency as string | undefined) ?? null,
        imageUrl: (p.imageUrl as string | undefined) ?? null,
      } satisfies Omit<Prisma.ProductCreateInput, 'sessionId' | 'waProductId' | 'meta'>;
      const meta =
        p.meta === undefined ? Prisma.JsonNull : (p.meta as Prisma.InputJsonValue);
      await this.db.product.upsert({
        where: { sessionId_waProductId: { sessionId, waProductId } },
        create: { sessionId, waProductId, ...data, meta },
        update: { ...data, meta },
      });
    }
  }

  async list(sessionId: string): Promise<Array<Record<string, unknown>>> {
    return this.db.product.findMany({ where: { sessionId } });
  }
}

import type { IOrderRepo, IProductRepo, IWppGateway } from '../core/ports/index.js';

export class CatalogService {
  constructor(
    private readonly products: IProductRepo,
    private readonly orders: IOrderRepo,
    private readonly gateway: IWppGateway,
  ) {}

  async syncProducts(sessionId: string): ReturnType<IProductRepo['list']> {
    const fresh = await this.gateway.listProducts(sessionId);
    if (fresh.length) await this.products.upsertMany(sessionId, fresh);
    return this.products.list(sessionId);
  }

  listProducts(sessionId: string): ReturnType<IProductRepo['list']> {
    return this.products.list(sessionId);
  }

  listOrders(sessionId: string): ReturnType<IOrderRepo['list']> {
    return this.orders.list(sessionId);
  }
}

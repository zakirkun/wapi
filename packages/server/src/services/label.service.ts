import type { ILabelRepo, IWppGateway } from '../core/ports/index.js';
import type { LabelAssignInput } from '../core/ports/wpp-gateway.js';

export class LabelService {
  constructor(
    private readonly repo: ILabelRepo,
    private readonly gateway: IWppGateway,
  ) {}

  async sync(sessionId: string): ReturnType<ILabelRepo['list']> {
    const fresh = await this.gateway.listLabels(sessionId);
    await this.repo.upsertMany(
      sessionId,
      fresh.map((l) => ({ waLabelId: l.id, name: l.name, color: l.color })),
    );
    return this.repo.list(sessionId);
  }

  list(sessionId: string): ReturnType<ILabelRepo['list']> {
    return this.repo.list(sessionId);
  }

  async create(sessionId: string, name: string, color?: number): Promise<{ id: string }> {
    const r = await this.gateway.createLabel(sessionId, name, color);
    await this.repo.upsertMany(sessionId, [{ waLabelId: r.id, name, color }]);
    return r;
  }

  async delete(sessionId: string, waLabelId: string): Promise<void> {
    await this.gateway.deleteLabel(sessionId, waLabelId);
    await this.repo.delete(sessionId, waLabelId);
  }

  assign(sessionId: string, input: LabelAssignInput): Promise<void> {
    return this.gateway.assignLabel(sessionId, input);
  }
}

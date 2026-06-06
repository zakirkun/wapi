import type { PrismaClient, Session } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type { ISessionRepo, CreateSessionInput } from '../../core/ports/repos.js';
import type { SessionRow, SessionStatus } from '../../core/domain/index.js';

function toRow(s: Session): SessionRow {
  return {
    id: s.id,
    name: s.name,
    apiKey: s.apiKey,
    status: s.status as SessionStatus,
    waJid: s.waJid,
    pushName: s.pushName,
    throttleMs: s.throttleMs,
    minuteCap: s.minuteCap,
    hourlyCap: s.hourlyCap,
    dailyCap: s.dailyCap,
    recipientCooldownSec: s.recipientCooldownSec,
    warmupEnabled: s.warmupEnabled,
    warmupStartedAt: s.warmupStartedAt,
    warmupOverride: (s.warmupOverride ?? null) as Record<string, number> | null,
    mimicryEnabled: s.mimicryEnabled,
    jitterPct: s.jitterPct,
    pausedUntil: s.pausedUntil,
    pausedReason: s.pausedReason,
    meta: (s.meta ?? null) as Record<string, unknown> | null,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

export class PrismaSessionRepo implements ISessionRepo {
  constructor(private readonly db: PrismaClient) {}

  async create(input: CreateSessionInput): Promise<SessionRow> {
    const row = await this.db.session.create({
      data: {
        name: input.name,
        apiKey: input.apiKey,
        warmupStartedAt: new Date(),
      },
    });
    return toRow(row);
  }

  async findById(id: string): Promise<SessionRow | null> {
    const row = await this.db.session.findUnique({ where: { id } });
    return row ? toRow(row) : null;
  }

  async findByApiKey(apiKey: string): Promise<SessionRow | null> {
    const row = await this.db.session.findUnique({ where: { apiKey } });
    return row ? toRow(row) : null;
  }

  async findByName(name: string): Promise<SessionRow | null> {
    const row = await this.db.session.findUnique({ where: { name } });
    return row ? toRow(row) : null;
  }

  async list(): Promise<SessionRow[]> {
    const rows = await this.db.session.findMany({ orderBy: { createdAt: 'desc' } });
    return rows.map(toRow);
  }

  async findRevivable(): Promise<SessionRow[]> {
    const rows = await this.db.session.findMany({
      where: { status: { in: ['CONNECTED', 'OPENING'] } },
    });
    return rows.map(toRow);
  }

  async updateStatus(id: string, status: SessionStatus): Promise<void> {
    await this.db.session.update({ where: { id }, data: { status } });
  }

  async updateIdentity(id: string, waJid: string, pushName: string | null): Promise<void> {
    await this.db.session.update({ where: { id }, data: { waJid, pushName } });
  }

  async updateThrottle(id: string, throttleMs: number): Promise<void> {
    await this.db.session.update({ where: { id }, data: { throttleMs } });
  }

  async setPause(id: string, until: Date | null, reason: string | null): Promise<void> {
    await this.db.session.update({
      where: { id },
      data: { pausedUntil: until, pausedReason: reason },
    });
  }

  async setLimits(
    id: string,
    patch: Partial<{
      minuteCap: number;
      hourlyCap: number;
      dailyCap: number;
      recipientCooldownSec: number;
    }>,
  ): Promise<void> {
    await this.db.session.update({ where: { id }, data: patch });
  }

  async setWarmup(
    id: string,
    patch: Partial<{
      warmupEnabled: boolean;
      warmupStartedAt: Date | null;
      warmupOverride: Record<string, number> | null;
    }>,
  ): Promise<void> {
    const data: Record<string, unknown> = {};
    if (patch.warmupEnabled !== undefined) data.warmupEnabled = patch.warmupEnabled;
    if (patch.warmupStartedAt !== undefined) data.warmupStartedAt = patch.warmupStartedAt;
    if (patch.warmupOverride !== undefined) {
      data.warmupOverride =
        patch.warmupOverride === null
          ? Prisma.JsonNull
          : (patch.warmupOverride as unknown as Prisma.InputJsonValue);
    }
    await this.db.session.update({ where: { id }, data });
  }

  async setMimicry(
    id: string,
    patch: Partial<{ mimicryEnabled: boolean; jitterPct: number }>,
  ): Promise<void> {
    await this.db.session.update({ where: { id }, data: patch });
  }

  async delete(id: string): Promise<void> {
    await this.db.session.delete({ where: { id } });
  }
}

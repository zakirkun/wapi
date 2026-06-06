import { randomBytes } from 'node:crypto';
import { AppError } from '../core/errors.js';
import type { SessionRow, SessionStatus } from '../core/domain/index.js';
import type {
  IEventBus,
  ISessionRepo,
  IWppGateway,
  QrSnapshot,
} from '../core/ports/index.js';

export interface CreateSessionResult {
  id: string;
  name: string;
  apiKey: string;
}

export class SessionService {
  constructor(
    private readonly repo: ISessionRepo,
    private readonly gateway: IWppGateway,
    private readonly eventBus: IEventBus,
  ) {
    this.eventBus.on('session.status', ({ sessionId, status }) => {
      this.repo.updateStatus(sessionId, status).catch(() => undefined);
    });
  }

  async create(name: string): Promise<CreateSessionResult> {
    const existing = await this.repo.findByName(name);
    if (existing) throw new AppError({ code: 'CONFLICT', status: 409, message: 'name in use' });
    const apiKey = generateApiKey();
    const row = await this.repo.create({ name, apiKey });
    return { id: row.id, name: row.name, apiKey: row.apiKey };
  }

  list(): Promise<SessionRow[]> {
    return this.repo.list();
  }

  async get(id: string): Promise<SessionRow & { status: SessionStatus }> {
    const row = await this.repo.findById(id);
    if (!row) throw AppError.sessionNotFound(id);
    const liveStatus = this.gateway.has(id) ? this.gateway.status(id) : row.status;
    return { ...row, status: liveStatus };
  }

  async start(id: string): Promise<void> {
    const row = await this.repo.findById(id);
    if (!row) throw AppError.sessionNotFound(id);
    await this.gateway.start(id);
    await this.repo.updateStatus(id, this.gateway.status(id));
  }

  async stop(id: string): Promise<void> {
    await this.gateway.stop(id);
    await this.repo.updateStatus(id, 'DISCONNECTED');
  }

  async destroy(id: string): Promise<void> {
    const row = await this.repo.findById(id);
    if (!row) throw AppError.sessionNotFound(id);
    await this.gateway.destroy(id);
    await this.repo.delete(id);
  }

  getQr(id: string): QrSnapshot | null {
    return this.gateway.getQr(id);
  }

  async setThrottle(id: string, throttleMs: number): Promise<void> {
    if (throttleMs < 0 || throttleMs > 60_000) {
      throw AppError.validation('throttleMs must be between 0 and 60000');
    }
    await this.repo.updateThrottle(id, throttleMs);
    if (typeof (this.gateway as unknown as { configureThrottle?: (id: string, ms: number) => void }).configureThrottle === 'function') {
      (this.gateway as unknown as { configureThrottle: (id: string, ms: number) => void }).configureThrottle(
        id,
        throttleMs,
      );
    }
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
    await this.requireSession(id);
    await this.repo.setLimits(id, patch);
  }

  async setWarmup(
    id: string,
    input: {
      enabled?: boolean;
      reset?: boolean;
      override?: Record<string, number> | null;
    },
  ): Promise<void> {
    await this.requireSession(id);
    const patch: Parameters<typeof this.repo.setWarmup>[1] = {};
    if (input.enabled !== undefined) patch.warmupEnabled = input.enabled;
    if (input.reset) patch.warmupStartedAt = new Date();
    if (input.override !== undefined) patch.warmupOverride = input.override;
    await this.repo.setWarmup(id, patch);
  }

  async setMimicry(
    id: string,
    patch: Partial<{ mimicryEnabled: boolean; jitterPct: number }>,
  ): Promise<void> {
    await this.requireSession(id);
    const out: Parameters<typeof this.repo.setMimicry>[1] = {};
    if (patch.mimicryEnabled !== undefined) out.mimicryEnabled = patch.mimicryEnabled;
    if (patch.jitterPct !== undefined) out.jitterPct = patch.jitterPct;
    await this.repo.setMimicry(id, out);
  }

  async setPause(id: string, until: Date | null, reason: string | null): Promise<void> {
    await this.requireSession(id);
    await this.repo.setPause(id, until, reason);
  }

  private async requireSession(id: string): Promise<void> {
    const row = await this.repo.findById(id);
    if (!row) throw AppError.sessionNotFound(id);
  }

  /** Restart all sessions persisted as CONNECTED/OPENING. Best-effort. */
  async revive(): Promise<{ ok: string[]; failed: Array<{ id: string; err: string }> }> {
    const rows = await this.repo.findRevivable();
    const ok: string[] = [];
    const failed: Array<{ id: string; err: string }> = [];
    for (const r of rows) {
      try {
        await this.gateway.start(r.id);
        ok.push(r.id);
      } catch (err) {
        await this.repo.updateStatus(r.id, 'DISCONNECTED').catch(() => undefined);
        failed.push({ id: r.id, err: err instanceof Error ? err.message : String(err) });
      }
    }
    return { ok, failed };
  }
}

function generateApiKey(): string {
  return `wapi_${randomBytes(24).toString('base64url')}`;
}

import type { Logger } from 'pino';
import type { Redis } from 'ioredis';
import type { IWebhookQueue } from '../core/ports/webhook-queue.js';
import type { IEventBus } from '../core/ports/event-bus.js';
import type { ISessionRepo } from '../core/ports/repos.js';
import type { SessionStatus } from '../core/domain/index.js';

const FAIL_WINDOW_MS = 60_000;
const FAIL_THRESHOLD = 5;
const PAUSE_MS = 5 * 60_000;
const IO_RATIO_THRESHOLD = 5;
const IO_RATIO_MIN_OUTBOUND = 50;
const IO_HISTORY_MS = 60 * 60_000;

export interface GuardServiceDeps {
  redis: Redis;
  sessionRepo: ISessionRepo;
  webhooks: IWebhookQueue;
  eventBus: IEventBus;
  logger: Logger;
}

/**
 * Watches outbound failures + I/O ratio + WA conflict/banned states.
 * Auto-pauses sessions on burst failures. Doubles throttle on suspicious ratios.
 */
export class GuardService {
  constructor(private readonly deps: GuardServiceDeps) {}

  async reportFailure(sessionId: string, code: string): Promise<void> {
    const key = `wapi:guard:fail:${sessionId}`;
    const now = Date.now();
    const r = this.deps.redis;
    await r
      .multi()
      .zadd(key, now, `${now}:${Math.random().toString(36).slice(2, 8)}`)
      .zremrangebyscore(key, 0, now - FAIL_WINDOW_MS)
      .pexpire(key, FAIL_WINDOW_MS * 2)
      .exec();
    const count = await r.zcount(key, now - FAIL_WINDOW_MS, '+inf');
    if (count >= FAIL_THRESHOLD) {
      const until = new Date(now + PAUSE_MS);
      this.deps.logger.warn({ sessionId, count, code }, 'burst fail → pausing session');
      await this.pauseSession(sessionId, until, `burst_fail:${code}`);
      await this.deps.webhooks
        .enqueue({
          sessionId,
          event: 'session.guard_triggered',
          payload: { guard: 'burst_fail', count, code, pausedUntil: until.toISOString() },
        })
        .catch(() => undefined);
    }
  }

  async reportSuccess(sessionId: string): Promise<void> {
    const key = `wapi:guard:fail:${sessionId}`;
    await this.deps.redis.del(key).catch(() => undefined);
  }

  async reportOutbound(sessionId: string): Promise<void> {
    await this.bumpCounter(`wapi:guard:io:out:${sessionId}`);
  }

  async reportInbound(sessionId: string): Promise<void> {
    await this.bumpCounter(`wapi:guard:io:in:${sessionId}`);
    // Cheap: only check ratio every ~10 inbounds (avoid hot path on every msg).
  }

  /** Periodic ratio check. Called by container interval. */
  async checkIoRatio(sessionId: string): Promise<void> {
    const out = Number(await this.deps.redis.get(`wapi:guard:io:out:${sessionId}`)) || 0;
    const inb = Number(await this.deps.redis.get(`wapi:guard:io:in:${sessionId}`)) || 0;
    if (out < IO_RATIO_MIN_OUTBOUND) return;
    const ratio = out / Math.max(inb, 1);
    if (ratio < IO_RATIO_THRESHOLD) return;
    const session = await this.deps.sessionRepo.findById(sessionId);
    if (!session) return;
    const newThrottle = Math.min(session.throttleMs * 2, 30_000);
    await this.deps.sessionRepo.updateThrottle(sessionId, newThrottle);
    this.deps.logger.warn(
      { sessionId, out, inb, ratio, newThrottle },
      'I/O ratio alarm → throttle doubled',
    );
    await this.deps.webhooks
      .enqueue({
        sessionId,
        event: 'session.guard_triggered',
        payload: { guard: 'io_ratio', out, in: inb, ratio, newThrottle },
      })
      .catch(() => undefined);
    // Reset counters so we don't keep doubling on the same window.
    await this.deps.redis
      .multi()
      .del(`wapi:guard:io:out:${sessionId}`)
      .del(`wapi:guard:io:in:${sessionId}`)
      .exec();
  }

  /** Called from gateway session.status events: trip ban guard. */
  async onSessionStatus(sessionId: string, status: SessionStatus): Promise<void> {
    if (status === 'BANNED' || status === 'CONFLICT') {
      this.deps.logger.error({ sessionId, status }, 'session ban/conflict — stopping sends');
      await this.pauseSession(
        sessionId,
        new Date(Date.now() + 365 * 24 * 60 * 60_000),
        `wa_state:${status}`,
      );
      await this.deps.webhooks
        .enqueue({
          sessionId,
          event: status === 'BANNED' ? 'session.banned' : 'session.guard_triggered',
          payload: { reason: status },
        })
        .catch(() => undefined);
    }
  }

  /** Returns the pause-until Date if currently paused, else null. */
  async getPauseStatus(
    sessionId: string,
  ): Promise<{ pausedUntil: Date | null; reason: string | null }> {
    const session = await this.deps.sessionRepo.findById(sessionId);
    if (!session) return { pausedUntil: null, reason: null };
    if (session.pausedUntil && session.pausedUntil > new Date()) {
      return { pausedUntil: session.pausedUntil, reason: session.pausedReason ?? null };
    }
    return { pausedUntil: null, reason: null };
  }

  private async bumpCounter(key: string): Promise<void> {
    await this.deps.redis
      .multi()
      .incr(key)
      .pexpire(key, IO_HISTORY_MS)
      .exec();
  }

  private async pauseSession(sessionId: string, until: Date, reason: string): Promise<void> {
    await this.deps.sessionRepo.setPause(sessionId, until, reason);
    this.deps.eventBus.emit('session.status', { sessionId, status: 'RATE_LIMITED' });
  }
}

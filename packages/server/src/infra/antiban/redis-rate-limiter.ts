import { Redis } from 'ioredis';
import type { IRateLimiter, RateCaps, RateCheckResult } from '../../core/ports/rate-limiter.js';

const MIN_MS = 60_000;
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/**
 * Sliding-window rate limiter using Redis sorted sets.
 * Keeps timestamps for the last DAY_MS only — small + cheap. Cooldown uses a
 * GETSET on a per-recipient key.
 */
export class RedisRateLimiter implements IRateLimiter {
  constructor(private readonly redis: Redis) {}

  async acquire(input: {
    sessionId: string;
    toJid: string;
    caps: RateCaps;
  }): Promise<RateCheckResult> {
    const now = Date.now();
    const cooldownKey = this.cooldownKey(input.sessionId, input.toJid);
    const sendsKey = this.sendsKey(input.sessionId);

    // Cooldown check
    const cooldownStr = await this.redis.get(cooldownKey);
    if (cooldownStr) {
      const last = Number(cooldownStr);
      const wait = last + input.caps.recipientCooldownSec * 1000 - now;
      if (wait > 0) {
        const usage = await this.usage(sendsKey, now);
        return { allowed: false, bucket: 'recipient', waitMs: wait, usage };
      }
    }

    // Trim sends older than 1d, then count for each window
    await this.redis.zremrangebyscore(sendsKey, 0, now - DAY_MS);
    const usage = await this.usage(sendsKey, now);

    if (usage.day >= input.caps.dailyCap) {
      const earliest = await this.earliest(sendsKey, now - DAY_MS);
      return {
        allowed: false,
        bucket: 'day',
        waitMs: earliest ? earliest + DAY_MS - now : DAY_MS,
        usage,
      };
    }
    if (usage.hour >= input.caps.hourlyCap) {
      const earliest = await this.earliest(sendsKey, now - HOUR_MS);
      return {
        allowed: false,
        bucket: 'hour',
        waitMs: earliest ? earliest + HOUR_MS - now : HOUR_MS,
        usage,
      };
    }
    if (usage.minute >= input.caps.minuteCap) {
      const earliest = await this.earliest(sendsKey, now - MIN_MS);
      return {
        allowed: false,
        bucket: 'minute',
        waitMs: earliest ? earliest + MIN_MS - now : MIN_MS,
        usage,
      };
    }

    // Reserve
    await this.redis
      .multi()
      .zadd(sendsKey, now, `${now}:${Math.random().toString(36).slice(2, 8)}`)
      .pexpire(sendsKey, DAY_MS + 60_000)
      .set(cooldownKey, String(now), 'PX', input.caps.recipientCooldownSec * 1000)
      .exec();

    return {
      allowed: true,
      bucket: null,
      waitMs: 0,
      usage: { minute: usage.minute + 1, hour: usage.hour + 1, day: usage.day + 1 },
    };
  }

  async inspect(sessionId: string): Promise<{ minute: number; hour: number; day: number }> {
    const sendsKey = this.sendsKey(sessionId);
    const now = Date.now();
    await this.redis.zremrangebyscore(sendsKey, 0, now - DAY_MS);
    return this.usage(sendsKey, now);
  }

  async reset(sessionId: string): Promise<void> {
    const sendsKey = this.sendsKey(sessionId);
    await this.redis.del(sendsKey);
    const cooldownPattern = `wapi:rl:cd:${sessionId}:*`;
    let cursor = '0';
    do {
      const [next, batch] = await this.redis.scan(cursor, 'MATCH', cooldownPattern, 'COUNT', 200);
      cursor = next;
      if (batch.length) await this.redis.del(...batch);
    } while (cursor !== '0');
  }

  private async usage(
    sendsKey: string,
    now: number,
  ): Promise<{ minute: number; hour: number; day: number }> {
    const [minute, hour, day] = await Promise.all([
      this.redis.zcount(sendsKey, now - MIN_MS, '+inf'),
      this.redis.zcount(sendsKey, now - HOUR_MS, '+inf'),
      this.redis.zcount(sendsKey, now - DAY_MS, '+inf'),
    ]);
    return { minute, hour, day };
  }

  private async earliest(sendsKey: string, since: number): Promise<number | null> {
    const rows = await this.redis.zrangebyscore(sendsKey, since, '+inf', 'LIMIT', 0, 1);
    if (!rows.length) return null;
    const score = await this.redis.zscore(sendsKey, rows[0] as string);
    return score ? Number(score) : null;
  }

  private sendsKey(sessionId: string): string {
    return `wapi:rl:sends:${sessionId}`;
  }
  private cooldownKey(sessionId: string, jid: string): string {
    return `wapi:rl:cd:${sessionId}:${jid}`;
  }
}

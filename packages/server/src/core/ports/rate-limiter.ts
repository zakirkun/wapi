export type RateBucket = 'minute' | 'hour' | 'day';

export interface RateCheckResult {
  allowed: boolean;
  /** Which cap caused denial (if any). */
  bucket: RateBucket | 'recipient' | null;
  /** ms to wait before retry succeeds (0 if allowed). */
  waitMs: number;
  /** Current usage per bucket. */
  usage: { minute: number; hour: number; day: number };
}

export interface RateCaps {
  minuteCap: number;
  hourlyCap: number;
  dailyCap: number;
  recipientCooldownSec: number;
}

export interface IRateLimiter {
  /** Check + reserve in one op. Returns waitMs > 0 if caller should delay. */
  acquire(input: {
    sessionId: string;
    toJid: string;
    caps: RateCaps;
  }): Promise<RateCheckResult>;
  /** Read current usage without reserving. */
  inspect(sessionId: string): Promise<{ minute: number; hour: number; day: number }>;
  /** Force-reset (admin op). */
  reset(sessionId: string): Promise<void>;
}

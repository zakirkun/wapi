import type { IWppGateway } from '../core/ports/wpp-gateway.js';

export interface MimicryConfig {
  enabled: boolean;
  jitterPct: number;
}

/**
 * Human-mimicry helpers used during outbound send. Cheap operations only.
 * - jitter(throttleMs) → randomised dwell time around base throttle
 * - typingPresence() → fire-and-forget composing/recording presence before send
 * - autoMarkRead() → mark the inbound chat as read when replying
 */
export class MimicryService {
  jitter(baseMs: number, cfg: MimicryConfig): number {
    if (!cfg.enabled || cfg.jitterPct <= 0) return baseMs;
    const pct = Math.min(Math.max(cfg.jitterPct, 0), 100) / 100;
    const min = Math.max(0, baseMs - baseMs * pct);
    const max = baseMs + baseMs * pct;
    return Math.floor(min + Math.random() * (max - min));
  }

  /** Optional pause modeling someone "typing". Returns ms slept. Capped 1-3s. */
  async typingPresence(
    gateway: IWppGateway,
    sessionId: string,
    to: string,
    cfg: MimicryConfig,
    state: 'composing' | 'recording' = 'composing',
  ): Promise<number> {
    if (!cfg.enabled) return 0;
    const ms = 1000 + Math.floor(Math.random() * 2000);
    try {
      await gateway.setPresence(sessionId, { to, state });
    } catch {
      return 0;
    }
    await new Promise((r) => setTimeout(r, ms));
    try {
      await gateway.setPresence(sessionId, { to, state: 'paused' });
    } catch {
      // ignore
    }
    return ms;
  }

  /** Mark a chat read before replying. Used when sending a reply to inbound. */
  async autoMarkRead(
    gateway: IWppGateway,
    sessionId: string,
    chatJid: string,
    cfg: MimicryConfig,
  ): Promise<void> {
    if (!cfg.enabled) return;
    try {
      await gateway.markRead(sessionId, chatJid);
    } catch {
      // ignore
    }
  }
}

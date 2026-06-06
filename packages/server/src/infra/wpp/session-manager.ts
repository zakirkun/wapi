import type { Whatsapp } from '@wppconnect-team/wppconnect';
import type { Logger } from 'pino';
import type { QrSnapshot } from '../../core/ports/wpp-gateway.js';
import type { SessionStatus } from '../../core/domain/index.js';

export interface SessionRuntime {
  sessionId: string;
  client: Whatsapp;
  status: SessionStatus;
  qr: QrSnapshot | null;
  lastEventAt: Date;
}

export class SessionManager {
  private readonly runtimes = new Map<string, SessionRuntime>();

  constructor(private readonly logger: Logger) {}

  has(sessionId: string): boolean {
    return this.runtimes.has(sessionId);
  }

  get(sessionId: string): SessionRuntime | undefined {
    return this.runtimes.get(sessionId);
  }

  set(runtime: SessionRuntime): void {
    this.runtimes.set(runtime.sessionId, runtime);
  }

  remove(sessionId: string): void {
    this.runtimes.delete(sessionId);
  }

  setStatus(sessionId: string, status: SessionStatus): void {
    const r = this.runtimes.get(sessionId);
    if (r) {
      r.status = status;
      r.lastEventAt = new Date();
    }
  }

  setQr(sessionId: string, qr: QrSnapshot | null): void {
    const r = this.runtimes.get(sessionId);
    if (r) r.qr = qr;
  }

  getQr(sessionId: string): QrSnapshot | null {
    return this.runtimes.get(sessionId)?.qr ?? null;
  }

  getStatus(sessionId: string): SessionStatus {
    return this.runtimes.get(sessionId)?.status ?? 'DISCONNECTED';
  }

  touch(sessionId: string): void {
    const r = this.runtimes.get(sessionId);
    if (r) r.lastEventAt = new Date();
  }

  async closeAll(): Promise<void> {
    for (const r of this.runtimes.values()) {
      try {
        await r.client.close();
      } catch (err) {
        this.logger.warn({ sessionId: r.sessionId, err }, 'session close error');
      }
    }
    this.runtimes.clear();
  }
}

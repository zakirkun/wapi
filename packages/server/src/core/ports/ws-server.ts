import type { WebhookEvent } from '../domain/index.js';

export interface WsBroadcast {
  sessionId: string;
  op: 'event' | 'qr' | 'status';
  event?: WebhookEvent;
  data: unknown;
}

export interface IWsServer {
  broadcast(input: WsBroadcast): void;
  /** Connection count for a session. */
  count(sessionId: string): number;
  closeAll(): Promise<void>;
}

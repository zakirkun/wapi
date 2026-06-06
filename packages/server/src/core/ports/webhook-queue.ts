import type { WebhookEvent } from '../domain/index.js';

export interface EnqueueInput {
  sessionId: string;
  event: WebhookEvent;
  payload: Record<string, unknown>;
}

export interface IWebhookQueue {
  enqueue(input: EnqueueInput): Promise<void>;
  /** Best-effort drain on shutdown. */
  close(): Promise<void>;
}

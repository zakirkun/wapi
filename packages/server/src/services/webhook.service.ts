import { randomBytes } from 'node:crypto';
import { AppError } from '../core/errors.js';
import type {
  DeliveryRow,
  IWebhookDeliveryRepo,
  IWebhookRepo,
  WebhookRow,
} from '../core/ports/repos.js';

export interface WebhookCreateInput {
  url: string;
  events: string[];
  secret?: string;
}

export class WebhookService {
  constructor(
    private readonly webhookRepo: IWebhookRepo,
    private readonly deliveryRepo: IWebhookDeliveryRepo,
  ) {}

  async create(sessionId: string, input: WebhookCreateInput): Promise<WebhookRow> {
    if (!input.url.startsWith('http')) throw AppError.validation('url must be http(s)');
    if (input.events.length === 0) throw AppError.validation('at least one event required');
    const secret = input.secret ?? randomBytes(24).toString('base64url');
    return this.webhookRepo.create({
      sessionId,
      url: input.url,
      secret,
      events: input.events,
    });
  }

  list(sessionId: string): Promise<WebhookRow[]> {
    return this.webhookRepo.list(sessionId);
  }

  async update(
    sessionId: string,
    id: string,
    patch: Partial<Pick<WebhookRow, 'url' | 'events' | 'status'>>,
  ): Promise<void> {
    const w = await this.webhookRepo.findById(id);
    if (!w || w.sessionId !== sessionId) throw AppError.notFound('webhook not found');
    await this.webhookRepo.update(id, patch);
  }

  async delete(sessionId: string, id: string): Promise<void> {
    const w = await this.webhookRepo.findById(id);
    if (!w || w.sessionId !== sessionId) throw AppError.notFound('webhook not found');
    await this.webhookRepo.delete(id);
  }

  async listDeliveries(sessionId: string, webhookId: string, limit = 50): Promise<DeliveryRow[]> {
    const w = await this.webhookRepo.findById(webhookId);
    if (!w || w.sessionId !== sessionId) throw AppError.notFound('webhook not found');
    return this.deliveryRepo.listForWebhook(webhookId, limit);
  }
}

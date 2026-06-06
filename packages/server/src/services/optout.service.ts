import { AppError } from '../core/errors.js';
import type {
  IOptOutKeywordRepo,
  IOptOutRepo,
  OptOutRow,
} from '../core/ports/v2-repos.js';
import type { IWebhookQueue } from '../core/ports/webhook-queue.js';

const DEFAULT_KEYWORDS = ['stop', 'unsubscribe', 'cancelar', 'sair'];

export class OptOutService {
  constructor(
    private readonly repo: IOptOutRepo,
    private readonly keywordRepo: IOptOutKeywordRepo,
    private readonly webhooks: IWebhookQueue,
  ) {}

  list(sessionId: string): Promise<OptOutRow[]> {
    return this.repo.list(sessionId);
  }

  isOptedOut(sessionId: string, jid: string): Promise<boolean> {
    return this.repo.isOptedOut(sessionId, jid);
  }

  async add(
    sessionId: string,
    jid: string,
    reason: string | null,
    source: 'manual' | 'keyword' | 'webhook' = 'manual',
  ): Promise<OptOutRow> {
    if (!jid) throw AppError.validation('jid required');
    const row = await this.repo.add(sessionId, jid, reason, source);
    await this.webhooks
      .enqueue({
        sessionId,
        event: 'optout.added',
        payload: { jid, reason, source },
      })
      .catch(() => undefined);
    return row;
  }

  async remove(sessionId: string, jid: string): Promise<void> {
    await this.repo.remove(sessionId, jid);
    await this.webhooks
      .enqueue({ sessionId, event: 'optout.removed', payload: { jid } })
      .catch(() => undefined);
  }

  listKeywords(sessionId: string): ReturnType<IOptOutKeywordRepo['list']> {
    return this.keywordRepo.list(sessionId);
  }

  setKeywords(sessionId: string, keywords: Array<{ keyword: string; enabled: boolean }>): Promise<void> {
    return this.keywordRepo.set(sessionId, keywords);
  }

  async seedDefaultsIfEmpty(sessionId: string): Promise<void> {
    const existing = await this.keywordRepo.list(sessionId);
    if (existing.length > 0) return;
    await this.keywordRepo.set(
      sessionId,
      DEFAULT_KEYWORDS.map((keyword) => ({ keyword, enabled: true })),
    );
  }

  /**
   * Inbound hook: returns matched keyword (and adds opt-out row) when body matches.
   */
  async matchInbound(sessionId: string, jid: string, body: string): Promise<string | null> {
    const matched = await this.keywordRepo.match(sessionId, body);
    if (!matched) return null;
    const already = await this.repo.isOptedOut(sessionId, jid);
    if (!already) {
      await this.add(sessionId, jid, `keyword:${matched}`, 'keyword');
    }
    return matched;
  }
}

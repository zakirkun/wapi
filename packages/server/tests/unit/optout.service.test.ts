import { describe, expect, it } from 'vitest';
import { OptOutService } from '../../src/services/optout.service.js';
import type {
  IOptOutKeywordRepo,
  IOptOutRepo,
  OptOutRow,
} from '../../src/core/ports/v2-repos.js';
import type { EnqueueInput, IWebhookQueue } from '../../src/core/ports/webhook-queue.js';

class FakeOptOutRepo implements IOptOutRepo {
  rows: OptOutRow[] = [];
  async list(sessionId: string): Promise<OptOutRow[]> {
    return this.rows.filter((r) => r.sessionId === sessionId);
  }
  async isOptedOut(sessionId: string, jid: string): Promise<boolean> {
    return this.rows.some((r) => r.sessionId === sessionId && r.jid === jid);
  }
  async add(sessionId: string, jid: string, reason: string | null, source: string): Promise<OptOutRow> {
    const row: OptOutRow = { sessionId, jid, reason, source, createdAt: new Date() };
    this.rows = this.rows.filter((r) => !(r.sessionId === sessionId && r.jid === jid));
    this.rows.push(row);
    return row;
  }
  async remove(sessionId: string, jid: string): Promise<void> {
    this.rows = this.rows.filter((r) => !(r.sessionId === sessionId && r.jid === jid));
  }
}

class FakeOptOutKeywordRepo implements IOptOutKeywordRepo {
  keywords: Array<{ sessionId: string; keyword: string; enabled: boolean }> = [];
  async list(sessionId: string): Promise<Array<{ keyword: string; enabled: boolean }>> {
    return this.keywords.filter((k) => k.sessionId === sessionId).map((k) => ({ keyword: k.keyword, enabled: k.enabled }));
  }
  async set(sessionId: string, kws: Array<{ keyword: string; enabled: boolean }>): Promise<void> {
    this.keywords = this.keywords.filter((k) => k.sessionId !== sessionId);
    for (const k of kws) this.keywords.push({ sessionId, keyword: k.keyword.toLowerCase(), enabled: k.enabled });
  }
  async match(sessionId: string, body: string): Promise<string | null> {
    const t = body.trim().toLowerCase();
    if (!t) return null;
    for (const k of this.keywords.filter((x) => x.sessionId === sessionId && x.enabled)) {
      if (t === k.keyword || t.startsWith(k.keyword + ' ')) return k.keyword;
    }
    return null;
  }
}

class FakeWebhookQueue implements IWebhookQueue {
  enqueued: EnqueueInput[] = [];
  async enqueue(input: EnqueueInput): Promise<void> {
    this.enqueued.push(input);
  }
  async close(): Promise<void> {}
}

describe('OptOutService', () => {
  it('seeds default keywords when empty', async () => {
    const k = new FakeOptOutKeywordRepo();
    const svc = new OptOutService(new FakeOptOutRepo(), k, new FakeWebhookQueue());
    await svc.seedDefaultsIfEmpty('s1');
    const list = await svc.listKeywords('s1');
    expect(list.length).toBeGreaterThanOrEqual(4);
    expect(list.map((l) => l.keyword)).toContain('stop');
  });

  it('matches inbound keyword and adds opt-out', async () => {
    const k = new FakeOptOutKeywordRepo();
    const r = new FakeOptOutRepo();
    const wq = new FakeWebhookQueue();
    const svc = new OptOutService(r, k, wq);
    await svc.seedDefaultsIfEmpty('s1');
    const matched = await svc.matchInbound('s1', '5511@c.us', 'STOP');
    expect(matched).toBe('stop');
    expect(await svc.isOptedOut('s1', '5511@c.us')).toBe(true);
    expect(wq.enqueued.find((e) => e.event === 'optout.added')).toBeDefined();
  });

  it('does not match unrelated bodies', async () => {
    const k = new FakeOptOutKeywordRepo();
    const svc = new OptOutService(new FakeOptOutRepo(), k, new FakeWebhookQueue());
    await svc.seedDefaultsIfEmpty('s1');
    expect(await svc.matchInbound('s1', '5511@c.us', 'hello there')).toBeNull();
  });
});

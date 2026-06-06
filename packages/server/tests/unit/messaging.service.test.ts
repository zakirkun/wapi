import { describe, expect, it } from 'vitest';
import { MessagingService } from '../../src/services/messaging.service.js';
import { FakeWppGateway } from '../fakes/fake-wpp-gateway.js';
import { InMemoryMessageRepo } from '../fakes/in-memory-message-repo.js';

describe('MessagingService.sendText', () => {
  it('persists row, calls gateway, marks sent', async () => {
    const gw = new FakeWppGateway();
    const repo = new InMemoryMessageRepo();
    gw.setStatus('s1', 'CONNECTED');
    gw.nextResult = {
      waId: 'WA1',
      ack: 1,
      timestamp: new Date('2024-01-01T00:00:00Z'),
      type: 'TEXT',
    };

    const svc = new MessagingService(gw, repo);
    const row = await svc.sendText('s1', { to: '5511@c.us', body: 'hi' });

    expect(row.waId).toBe('WA1');
    expect(row.status).toBe('SENT');
    expect(repo.rows).toHaveLength(1);
    expect(gw.sent).toHaveLength(1);
    expect(gw.sent[0]?.type).toBe('text');
  });

  it('honours Idempotency-Key — second call returns prior row', async () => {
    const gw = new FakeWppGateway();
    const repo = new InMemoryMessageRepo();
    gw.setStatus('s1', 'CONNECTED');

    const svc = new MessagingService(gw, repo);
    const a = await svc.sendText('s1', { to: '5511@c.us', body: 'hi' }, { idemKey: 'k1' });
    const b = await svc.sendText('s1', { to: '5511@c.us', body: 'hi' }, { idemKey: 'k1' });

    expect(b.id).toBe(a.id);
    expect(repo.rows).toHaveLength(1);
    expect(gw.sent).toHaveLength(1);
  });

  it('records FAILED on gateway error', async () => {
    const gw = new FakeWppGateway();
    const repo = new InMemoryMessageRepo();
    gw.setStatus('s1', 'CONNECTED');
    gw.sendText = async () => {
      throw new Error('boom');
    };

    const svc = new MessagingService(gw, repo);
    await expect(svc.sendText('s1', { to: '5511@c.us', body: 'x' })).rejects.toThrow();
    expect(repo.rows[0]?.status).toBe('FAILED');
    expect(repo.rows[0]?.errorMsg).toBe('boom');
  });
});

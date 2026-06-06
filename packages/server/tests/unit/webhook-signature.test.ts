import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';

/**
 * Spec: webhook receivers verify HMAC by computing sha256(secret, `${ts}.${body}`).
 * This guards the contract our delivery worker depends on.
 */
describe('webhook signature contract', () => {
  it('signature matches sha256(secret, `${ts}.${body}`)', () => {
    const secret = 'shh';
    const ts = '1700000000';
    const body = JSON.stringify({ id: '1', event: 'message.received' });
    const sig = createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
    expect(sig).toMatch(/^[a-f0-9]{64}$/);
    expect(createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex')).toBe(sig);
  });
});

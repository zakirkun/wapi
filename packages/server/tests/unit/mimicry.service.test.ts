import { describe, expect, it } from 'vitest';
import { MimicryService } from '../../src/services/mimicry.service.js';

describe('MimicryService.jitter', () => {
  const svc = new MimicryService();

  it('returns base when disabled', () => {
    expect(svc.jitter(1000, { enabled: false, jitterPct: 50 })).toBe(1000);
  });

  it('returns value within ±jitterPct', () => {
    for (let i = 0; i < 50; i++) {
      const out = svc.jitter(1000, { enabled: true, jitterPct: 50 });
      expect(out).toBeGreaterThanOrEqual(500);
      expect(out).toBeLessThanOrEqual(1500);
    }
  });

  it('clamps jitterPct to [0,100]', () => {
    const out = svc.jitter(1000, { enabled: true, jitterPct: 999 });
    expect(out).toBeGreaterThanOrEqual(0);
    expect(out).toBeLessThanOrEqual(2000);
  });

  it('returns base when jitterPct is 0', () => {
    expect(svc.jitter(1000, { enabled: true, jitterPct: 0 })).toBe(1000);
  });
});

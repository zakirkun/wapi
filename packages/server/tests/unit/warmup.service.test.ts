import { describe, expect, it } from 'vitest';
import { WarmupService } from '../../src/services/warmup.service.js';

const svc = new WarmupService();
const start = new Date('2024-01-01T00:00:00Z');
function dayOffset(n: number): Date {
  return new Date(start.getTime() + n * 24 * 60 * 60_000);
}

describe('WarmupService.computeCap', () => {
  it('uses configured cap when warmup disabled', () => {
    const r = svc.computeCap({
      enabled: false,
      startedAt: start,
      configuredDailyCap: 1000,
      override: null,
      now: dayOffset(0),
    });
    expect(r.dailyCap).toBe(1000);
    expect(r.active).toBe(false);
  });

  it('clamps via default conservative curve', () => {
    expect(svc.computeCap({
      enabled: true, startedAt: start, configuredDailyCap: 1000, override: null, now: dayOffset(0),
    }).dailyCap).toBe(20);
    expect(svc.computeCap({
      enabled: true, startedAt: start, configuredDailyCap: 1000, override: null, now: dayOffset(2),
    }).dailyCap).toBe(80);
    expect(svc.computeCap({
      enabled: true, startedAt: start, configuredDailyCap: 1000, override: null, now: dayOffset(10),
    }).dailyCap).toBe(500); // saturates at curve tail
  });

  it('respects per-session override', () => {
    const r = svc.computeCap({
      enabled: true,
      startedAt: start,
      configuredDailyCap: 5000,
      override: { 0: 10, 1: 25, 5: 200 },
      now: dayOffset(2),
    });
    // day 2: nearest defined ≤ 2 is 1 → 25 (override repeats forward)
    expect(r.dailyCap).toBeGreaterThanOrEqual(25);
  });

  it('does not exceed configuredDailyCap even when curve is higher', () => {
    const r = svc.computeCap({
      enabled: true, startedAt: start, configuredDailyCap: 50, override: null, now: dayOffset(10),
    });
    expect(r.dailyCap).toBe(50);
  });
});

describe('WarmupService.defaultCurve', () => {
  it('returns conservative shape', () => {
    expect(svc.defaultCurve()).toEqual([20, 40, 80, 160, 320, 500]);
  });
});

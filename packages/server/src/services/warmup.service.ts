/**
 * Conservative warmup curve for fresh sessions.
 * Index 0 = first day (lowest cap). Beyond index length → use last value.
 */
const DEFAULT_CURVE = [20, 40, 80, 160, 320, 500];

export interface WarmupComputed {
  /** 0-indexed day since warmup started (or 0 if never started). */
  day: number;
  /** Effective daily cap to enforce now. */
  dailyCap: number;
  /** True when curve still ramping (cap < configuredDailyCap). */
  active: boolean;
}

export class WarmupService {
  /**
   * Compute today's daily cap.
   *
   * - When warmup is disabled or not started, return configured `dailyCap` (no clamp).
   * - Otherwise pick the lower of curve[day] and configured `dailyCap`.
   * - If a session-specific override is provided, use it instead of the default curve.
   */
  computeCap(input: {
    enabled: boolean;
    startedAt: Date | null;
    configuredDailyCap: number;
    override: Record<string, number> | null;
    now: Date;
  }): WarmupComputed {
    if (!input.enabled || !input.startedAt) {
      return { day: 0, dailyCap: input.configuredDailyCap, active: false };
    }
    const day = Math.max(
      0,
      Math.floor(
        (input.now.getTime() - input.startedAt.getTime()) / (24 * 60 * 60_000),
      ),
    );
    const curve = input.override ? this.coerceOverride(input.override) : DEFAULT_CURVE;
    const curveCap = curve[Math.min(day, curve.length - 1)] ?? input.configuredDailyCap;
    const cap = Math.min(curveCap, input.configuredDailyCap);
    return { day, dailyCap: cap, active: cap < input.configuredDailyCap };
  }

  defaultCurve(): number[] {
    return [...DEFAULT_CURVE];
  }

  private coerceOverride(override: Record<string, number>): number[] {
    const entries = Object.entries(override)
      .map(([k, v]) => [Number(k), v] as const)
      .filter(([k, v]) => Number.isFinite(k) && k >= 0 && Number.isFinite(v) && v > 0)
      .sort((a, b) => a[0] - b[0]);
    if (entries.length === 0) return DEFAULT_CURVE;
    const out: number[] = [];
    for (const [day, cap] of entries) {
      while (out.length < day) out.push(cap);
      out[day] = cap;
    }
    return out;
  }
}

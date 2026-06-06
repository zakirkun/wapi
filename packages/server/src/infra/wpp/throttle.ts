import PQueue from 'p-queue';

/** Per-session FIFO queue with throttle: concurrency=1, min interval between starts. */
export class ThrottleRegistry {
  private readonly queues = new Map<string, PQueue>();
  private readonly intervalMs = new Map<string, number>();

  configure(sessionId: string, intervalMs: number): void {
    this.intervalMs.set(sessionId, intervalMs);
    const q = this.queues.get(sessionId);
    if (q) q.clear();
    this.queues.delete(sessionId);
  }

  remove(sessionId: string): void {
    const q = this.queues.get(sessionId);
    if (q) q.clear();
    this.queues.delete(sessionId);
    this.intervalMs.delete(sessionId);
  }

  run<T>(sessionId: string, task: () => Promise<T>): Promise<T> {
    const q = this.getOrCreate(sessionId);
    return q.add(task, { throwOnTimeout: false }) as Promise<T>;
  }

  private getOrCreate(sessionId: string): PQueue {
    const existing = this.queues.get(sessionId);
    if (existing) return existing;
    const interval = this.intervalMs.get(sessionId) ?? 1000;
    const q = new PQueue({
      concurrency: 1,
      interval,
      intervalCap: 1,
      carryoverConcurrencyCount: true,
    });
    this.queues.set(sessionId, q);
    return q;
  }
}

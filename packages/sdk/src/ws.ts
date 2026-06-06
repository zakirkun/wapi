export interface WapiSocketOptions {
  baseUrl: string;        // http(s)://...
  sessionId: string;
  apiKey: string;
  /** ws subprotocol auth ("subprotocol") | URL ?token=... ("query"). Default subprotocol. */
  authMode?: 'subprotocol' | 'query';
  /** Inject a WebSocket impl (e.g. ws Node module) when global fetch/WebSocket unavailable. */
  WebSocketImpl?: typeof WebSocket;
}

export interface WapiSocketEvent {
  op: string;
  event?: string;
  data?: unknown;
  ts?: string;
  [k: string]: unknown;
}

type Listener = (evt: WapiSocketEvent) => void;

/**
 * WS helper with auto-ping and typed listeners.
 * Works in Node 20+ (global WebSocket) and browsers. Pass a custom WebSocketImpl
 * (e.g. `ws` package) for older runtimes.
 */
export class WapiSocket {
  private ws: WebSocket | null = null;
  private readonly listeners = new Set<Listener>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;

  constructor(private readonly opts: WapiSocketOptions) {}

  open(): void {
    if (this.ws) return;
    const url = this.buildUrl();
    const Impl = this.opts.WebSocketImpl ?? (globalThis as { WebSocket?: typeof WebSocket }).WebSocket;
    if (!Impl) throw new Error('No WebSocket implementation available');
    const protocols =
      (this.opts.authMode ?? 'subprotocol') === 'subprotocol'
        ? [`bearer.${this.opts.apiKey}`, 'wapi.v1']
        : ['wapi.v1'];
    this.ws = new Impl(url, protocols);
    this.ws.addEventListener('message', (evt) => {
      try {
        const parsed = JSON.parse(typeof evt.data === 'string' ? evt.data : '') as WapiSocketEvent;
        for (const l of this.listeners) l(parsed);
      } catch {
        // ignore non-JSON frames
      }
    });
    this.ws.addEventListener('close', () => {
      this.stopPing();
    });
    this.ws.addEventListener('open', () => {
      this.startPing();
    });
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  send(payload: unknown): void {
    if (!this.ws) throw new Error('socket not open');
    this.ws.send(JSON.stringify(payload));
  }

  subscribe(events: string[]): void {
    this.send({ op: 'subscribe', events });
  }

  unsubscribe(events: string[]): void {
    this.send({ op: 'unsubscribe', events });
  }

  close(): void {
    this.closed = true;
    this.stopPing();
    this.ws?.close(1000, 'client close');
    this.ws = null;
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (this.closed || !this.ws) return;
      try {
        this.ws.send(JSON.stringify({ op: 'ping' }));
      } catch {
        // ignore
      }
    }, 30_000);
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private buildUrl(): string {
    const base = this.opts.baseUrl.replace(/^http/, 'ws').replace(/\/$/, '');
    const url = `${base}/v1/sessions/${this.opts.sessionId}/ws`;
    if ((this.opts.authMode ?? 'subprotocol') === 'query') {
      return `${url}?token=${encodeURIComponent(this.opts.apiKey)}`;
    }
    return url;
  }
}

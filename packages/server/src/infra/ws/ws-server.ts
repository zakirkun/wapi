import type { Logger } from 'pino';
import type { WSContext } from 'hono/ws';
import type { IEventBus } from '../../core/ports/event-bus.js';
import type { IWsServer, WsBroadcast } from '../../core/ports/ws-server.js';
import type { DomainEvents, WebhookEvent } from '../../core/domain/index.js';

interface ConnState {
  ws: WSContext;
  sessionId: string;
  isMaster: boolean;
  subscribed: Set<WebhookEvent> | null; // null = all
  outbound: string[];
  lastPingAt: number;
  closed: boolean;
}

const FORWARD_EVENTS: ReadonlyArray<keyof DomainEvents> = [
  'message.received',
  'message.ack',
  'message.revoke',
  'message.edit',
  'message.reaction',
  'message.viewed',
  'chat.update',
  'presence.update',
  'group.participants_changed',
  'group.update',
  'call.incoming',
  'session.status',
  'campaign.started',
  'campaign.completed',
  'campaign.target.update',
  'optout.added',
  'optout.removed',
  'newsletter.created',
  'newsletter.message.received',
  'community.linked',
  'community.unlinked',
  'poll.vote',
  'media.processed',
];

const BUFFER_MAX = 256;
const PING_TIMEOUT_MS = 90_000;

export class WsServer implements IWsServer {
  private readonly conns = new Map<string, Set<ConnState>>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly eventBus: IEventBus,
    private readonly logger: Logger,
  ) {}

  start(): void {
    for (const event of FORWARD_EVENTS) {
      this.eventBus.on(event, (payload) => this.fanout(event, payload));
    }
    this.timer = setInterval(() => this.heartbeatTick(), 30_000);
    this.timer.unref?.();
  }

  count(sessionId: string): number {
    return this.conns.get(sessionId)?.size ?? 0;
  }

  broadcast(input: WsBroadcast): void {
    const set = this.conns.get(input.sessionId);
    if (!set) return;
    const frame = JSON.stringify({
      op: input.op,
      ...(input.event ? { event: input.event } : {}),
      data: input.data,
      ts: new Date().toISOString(),
    });
    for (const c of set) this.send(c, frame, input.op === 'event' ? input.event : undefined);
  }

  async closeAll(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    for (const set of this.conns.values()) {
      for (const c of set) {
        c.closed = true;
        try {
          c.ws.close(1001, 'shutdown');
        } catch {
          // ignore
        }
      }
    }
    this.conns.clear();
  }

  /** Called by route after upgrade succeeds. */
  attach(conn: {
    ws: WSContext;
    sessionId: string;
    isMaster: boolean;
  }): void {
    const state: ConnState = {
      ws: conn.ws,
      sessionId: conn.sessionId,
      isMaster: conn.isMaster,
      subscribed: null,
      outbound: [],
      lastPingAt: Date.now(),
      closed: false,
    };
    if (!this.conns.has(conn.sessionId)) this.conns.set(conn.sessionId, new Set());
    this.conns.get(conn.sessionId)!.add(state);

    this.send(state, JSON.stringify({ op: 'welcome', sessionId: conn.sessionId, version: 'wapi.v1' }));
  }

  detach(ws: WSContext): void {
    for (const [sessionId, set] of this.conns) {
      for (const c of set) {
        if (c.ws === ws) {
          c.closed = true;
          set.delete(c);
          if (set.size === 0) this.conns.delete(sessionId);
          return;
        }
      }
    }
  }

  handleClient(ws: WSContext, raw: string): void {
    const conn = this.findByWs(ws);
    if (!conn) return;
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      this.send(conn, JSON.stringify({ op: 'error', code: 'BAD_JSON', message: 'invalid json' }));
      return;
    }
    const m = msg as { op?: string; events?: unknown };
    switch (m.op) {
      case 'ping':
        conn.lastPingAt = Date.now();
        this.send(conn, JSON.stringify({ op: 'pong', ts: new Date().toISOString() }));
        return;
      case 'subscribe':
      case 'unsubscribe': {
        const events = Array.isArray(m.events) ? (m.events as string[]) : [];
        if (m.op === 'subscribe') {
          if (!conn.subscribed) conn.subscribed = new Set();
          for (const e of events) conn.subscribed.add(e as WebhookEvent);
        } else {
          if (!conn.subscribed) conn.subscribed = new Set(FORWARD_EVENTS as readonly WebhookEvent[]);
          for (const e of events) conn.subscribed.delete(e as WebhookEvent);
        }
        this.send(conn, JSON.stringify({ op: 'ack', sub: [...conn.subscribed] }));
        return;
      }
      default:
        this.send(conn, JSON.stringify({ op: 'error', code: 'BAD_OP', message: 'unknown op' }));
    }
  }

  private fanout<K extends keyof DomainEvents>(name: K, payload: DomainEvents[K]): void {
    const sessionId = (payload as { sessionId?: string }).sessionId;
    if (!sessionId) return;
    const event = name as WebhookEvent;
    this.broadcast({ sessionId, op: 'event', event, data: payload });
  }

  private send(conn: ConnState, frame: string, event?: WebhookEvent): void {
    if (conn.closed) return;
    if (event && conn.subscribed && !conn.subscribed.has(event)) return;
    if (conn.outbound.length >= BUFFER_MAX) {
      // drop oldest non-critical
      const idx = conn.outbound.findIndex((f) => !/"event":"message\./.test(f));
      if (idx >= 0) conn.outbound.splice(idx, 1);
      else {
        try {
          conn.ws.close(4413, 'buffer overflow');
        } catch {
          // ignore
        }
        conn.closed = true;
        return;
      }
    }
    conn.outbound.push(frame);
    try {
      conn.ws.send(frame);
      conn.outbound.pop();
    } catch (err) {
      this.logger.warn({ err }, 'ws send failed');
    }
  }

  private heartbeatTick(): void {
    const now = Date.now();
    for (const set of this.conns.values()) {
      for (const c of set) {
        if (now - c.lastPingAt > PING_TIMEOUT_MS) {
          try {
            c.ws.close(4408, 'heartbeat timeout');
          } catch {
            // ignore
          }
          c.closed = true;
        }
      }
    }
  }

  private findByWs(ws: WSContext): ConnState | null {
    for (const set of this.conns.values()) {
      for (const c of set) if (c.ws === ws) return c;
    }
    return null;
  }
}

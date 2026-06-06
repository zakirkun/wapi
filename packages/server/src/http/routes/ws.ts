import { Hono } from 'hono';
import type { UpgradeWebSocket } from 'hono/ws';
import type { ISessionRepo } from '../../core/ports/repos.js';
import type { WsServer } from '../../infra/ws/ws-server.js';
import type { Env } from '../../env.js';

export interface WsRouteDeps {
  sessionRepo: ISessionRepo;
  ws: WsServer;
  env: Pick<Env, 'MASTER_API_KEY'>;
  upgradeWebSocket: UpgradeWebSocket;
}

function pickToken(req: Request): string | null {
  const proto = req.headers.get('sec-websocket-protocol');
  if (proto) {
    const parts = proto.split(',').map((p) => p.trim());
    const bearer = parts.find((p) => p.startsWith('bearer.'));
    if (bearer) return bearer.slice('bearer.'.length);
  }
  const url = new URL(req.url);
  return url.searchParams.get('token');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function wsRouter(deps: WsRouteDeps): Hono {
  const r = new Hono();
  r.get(
    '/sessions/:id/ws',
    deps.upgradeWebSocket(async (c) => {
      const sessionId = c.req.param('id')!;
      const token = pickToken(c.req.raw);
      let isMaster = false;
      let allowed = false;
      if (token) {
        if (timingSafeEqual(token, deps.env.MASTER_API_KEY)) {
          isMaster = true;
          allowed = true;
        } else {
          const session = await deps.sessionRepo.findByApiKey(token);
          if (session && session.id === sessionId) allowed = true;
        }
      }

      return {
        onOpen(_evt, ws) {
          if (!allowed) {
            try {
              ws.close(4401, 'unauthorized');
            } catch {
              // ignore
            }
            return;
          }
          deps.ws.attach({ ws, sessionId, isMaster });
        },
        onMessage(evt, ws) {
          const raw = typeof evt.data === 'string' ? evt.data : '';
          if (!raw) return;
          deps.ws.handleClient(ws, raw);
        },
        onClose(_evt, ws) {
          deps.ws.detach(ws);
        },
        onError(_err, ws) {
          deps.ws.detach(ws);
        },
      };
    }),
  );
  return r;
}

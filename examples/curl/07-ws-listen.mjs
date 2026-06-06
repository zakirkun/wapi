#!/usr/bin/env node
/**
 * 07-ws-listen.mjs
 * Connect to wapi WebSocket using subprotocol auth and print events.
 *
 * Usage: WAPI_BASE_URL=http://localhost:3000 node examples/curl/07-ws-listen.mjs
 *   (reads sessionId + apiKey from examples/.session)
 */
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';

const baseUrl = process.env.WAPI_BASE_URL ?? 'http://localhost:3000';
const sess = JSON.parse(readFileSync('examples/.session', 'utf8'));

const wsUrl = baseUrl.replace(/^http/, 'ws') + `/v1/sessions/${sess.id}/ws`;
const ws = new WebSocket(wsUrl, [`bearer.${sess.apiKey}`, 'wapi.v1']);

ws.on('open', () => {
  console.error('open');
  setInterval(() => ws.send(JSON.stringify({ op: 'ping' })), 30_000);
});
ws.on('message', (raw) => {
  console.log(raw.toString());
});
ws.on('close', (code, reason) => {
  console.error('close', code, reason.toString());
  process.exit(0);
});
ws.on('error', (err) => console.error('err', err.message));

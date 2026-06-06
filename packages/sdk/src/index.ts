/**
 * @zakirkun/wapi-sdk public API.
 * Types are generated from the OpenAPI spec via `pnpm sdk:gen`.
 * This package keeps the surface intentionally thin: a fetch wrapper, a few
 * ergonomic helpers, and a WebSocket helper.
 */

export { WapiClient, WapiError } from './client.js';
export type { WapiClientOptions, WapiRequestInit } from './client.js';
export { WapiSocket } from './ws.js';
export type { WapiSocketOptions, WapiSocketEvent } from './ws.js';

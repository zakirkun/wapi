export interface WapiClientOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
  defaultHeaders?: Record<string, string>;
}

export interface WapiRequestInit {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  headers?: Record<string, string>;
  /** Bypass JSON parsing — returns the raw Response. */
  raw?: boolean;
}

export class WapiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly correlationId: string | null;

  constructor(status: number, payload: unknown) {
    const body = (payload ?? {}) as {
      error?: { code?: string; message?: string; details?: unknown; correlationId?: string };
    };
    super(body.error?.message ?? `HTTP ${status}`);
    this.name = 'WapiError';
    this.status = status;
    this.code = body.error?.code ?? 'INTERNAL';
    this.details = body.error?.details;
    this.correlationId = body.error?.correlationId ?? null;
  }
}

/** Thin fetch wrapper with bearer auth + JSON handling. */
export class WapiClient {
  private readonly fetch: typeof fetch;

  constructor(private readonly opts: WapiClientOptions) {
    this.fetch = opts.fetchImpl ?? fetch;
  }

  /** Generic request. Use the helper methods below for ergonomics. */
  async request<T = unknown>(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    init: WapiRequestInit = {},
  ): Promise<T> {
    const url = this.buildUrl(path, init.query);
    const res = await this.fetch(url, {
      method,
      headers: {
        accept: 'application/json',
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        authorization: `Bearer ${this.opts.apiKey}`,
        ...this.opts.defaultHeaders,
        ...init.headers,
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    if (init.raw) return res as unknown as T;
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new WapiError(res.status, body);
    }
    if (res.status === 204) return undefined as T;
    const ct = res.headers.get('content-type') ?? '';
    if (ct.includes('application/json')) return (await res.json()) as T;
    return (await res.arrayBuffer()) as unknown as T;
  }

  // ─── Sessions ─────────────────────────────────────────────────────────

  createSession(name: string): Promise<{ id: string; name: string; apiKey: string }> {
    return this.request('POST', '/v1/sessions', { body: { name } });
  }
  listSessions(): Promise<{ items: Array<{ id: string; name: string; status: string }> }> {
    return this.request('GET', '/v1/sessions');
  }
  getSession(id: string): Promise<unknown> {
    return this.request('GET', `/v1/sessions/${id}`);
  }
  startSession(id: string): Promise<{ ok: true }> {
    return this.request('POST', `/v1/sessions/${id}/start`);
  }
  async qr(id: string): Promise<Uint8Array> {
    const res = (await this.request('GET', `/v1/sessions/${id}/qr`, { raw: true })) as Response;
    if (!res.ok) throw new WapiError(res.status, await res.json().catch(() => ({})));
    return new Uint8Array(await res.arrayBuffer());
  }
  setThrottle(id: string, throttleMs: number): Promise<{ ok: true; throttleMs: number }> {
    return this.request('POST', `/v1/sessions/${id}/throttle`, { body: { throttleMs } });
  }

  // ─── Messages ─────────────────────────────────────────────────────────

  sendText(input: { to: string; body: string; quotedWaId?: string }): Promise<unknown> {
    return this.request('POST', '/v1/messages/text', { body: input });
  }
  sendMedia(input: {
    to: string;
    type: 'image' | 'video' | 'audio' | 'ptt' | 'document' | 'sticker';
    base64: string;
    mimetype: string;
    filename?: string;
    caption?: string;
  }): Promise<unknown> {
    return this.request('POST', '/v1/messages/media', { body: input });
  }
  listMessages(query: {
    chatId?: string;
    before?: string;
    limit?: number;
  }): Promise<{ items: unknown[] }> {
    return this.request('GET', '/v1/messages', { query });
  }

  // ─── Webhooks ─────────────────────────────────────────────────────────

  registerWebhook(input: { url: string; events: string[]; secret?: string }): Promise<unknown> {
    return this.request('POST', '/v1/webhooks', { body: input });
  }
  listWebhooks(): Promise<{ items: unknown[] }> {
    return this.request('GET', '/v1/webhooks');
  }

  // ─── Campaigns + templates ────────────────────────────────────────────

  createTemplate(input: {
    name: string;
    type: 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT' | 'LIST' | 'BUTTONS';
    body?: string;
    variables?: string[];
  }): Promise<unknown> {
    return this.request('POST', '/v1/templates', { body: input });
  }
  createCampaign(input: {
    name: string;
    templateId?: string;
    inlineBody?: string;
    targets?: Array<{ toJid: string; vars?: Record<string, unknown> }>;
  }): Promise<unknown> {
    return this.request('POST', '/v1/campaigns', { body: input });
  }
  startCampaign(id: string): Promise<{ ok: true }> {
    return this.request('POST', `/v1/campaigns/${id}/start`);
  }
  pauseCampaign(id: string): Promise<{ ok: true }> {
    return this.request('POST', `/v1/campaigns/${id}/pause`);
  }
  resumeCampaign(id: string): Promise<{ ok: true }> {
    return this.request('POST', `/v1/campaigns/${id}/resume`);
  }
  cancelCampaign(id: string): Promise<{ ok: true }> {
    return this.request('POST', `/v1/campaigns/${id}/cancel`);
  }

  // ─── Opt-out ─────────────────────────────────────────────────────────

  listOptouts(): Promise<{ items: unknown[] }> {
    return this.request('GET', '/v1/optouts');
  }
  addOptout(jid: string, reason?: string): Promise<unknown> {
    return this.request('POST', '/v1/optouts', { body: { jid, reason } });
  }

  private buildUrl(path: string, query?: WapiRequestInit['query']): string {
    const base = this.opts.baseUrl.replace(/\/$/, '');
    const url = `${base}${path.startsWith('/') ? '' : '/'}${path}`;
    if (!query) return url;
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined) continue;
      qs.append(k, String(v));
    }
    const s = qs.toString();
    return s ? `${url}?${s}` : url;
  }
}

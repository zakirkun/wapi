import type {
  DeliveryStatus,
  MsgDirection,
  MsgStatus,
  MsgType,
  SessionRow,
  SessionStatus,
  WebhookStatus,
} from '../domain/index.js';

export interface CreateSessionInput {
  name: string;
  apiKey: string;
}

export interface ISessionRepo {
  create(input: CreateSessionInput): Promise<SessionRow>;
  findById(id: string): Promise<SessionRow | null>;
  findByApiKey(apiKey: string): Promise<SessionRow | null>;
  findByName(name: string): Promise<SessionRow | null>;
  list(): Promise<SessionRow[]>;
  findRevivable(): Promise<SessionRow[]>;
  updateStatus(id: string, status: SessionStatus): Promise<void>;
  updateIdentity(id: string, waJid: string, pushName: string | null): Promise<void>;
  updateThrottle(id: string, throttleMs: number): Promise<void>;
  setPause(id: string, until: Date | null, reason: string | null): Promise<void>;
  setLimits(
    id: string,
    patch: Partial<{
      minuteCap: number;
      hourlyCap: number;
      dailyCap: number;
      recipientCooldownSec: number;
    }>,
  ): Promise<void>;
  setWarmup(
    id: string,
    patch: Partial<{
      warmupEnabled: boolean;
      warmupStartedAt: Date | null;
      warmupOverride: Record<string, number> | null;
    }>,
  ): Promise<void>;
  setMimicry(
    id: string,
    patch: Partial<{ mimicryEnabled: boolean; jitterPct: number }>,
  ): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface ISessionTokenRepo {
  get(sessionId: string): Promise<unknown | null>;
  set(sessionId: string, data: unknown): Promise<void>;
  remove(sessionId: string): Promise<void>;
  list(): Promise<string[]>;
}

export interface CreateMessageInput {
  sessionId: string;
  waId?: string | null;
  chatId: string;
  fromJid?: string | null;
  toJid?: string | null;
  direction: MsgDirection;
  type: MsgType;
  status?: MsgStatus;
  body?: string | null;
  caption?: string | null;
  mediaUrl?: string | null;
  mediaMime?: string | null;
  mediaSize?: number | null;
  mediaSha256?: string | null;
  quotedWaId?: string | null;
  reactionTo?: string | null;
  raw?: Record<string, unknown> | null;
  idemKey?: string | null;
  timestamp: Date;
}

export interface MessageRow extends Required<Pick<CreateMessageInput, 'sessionId'>> {
  id: string;
  waId: string | null;
  chatId: string;
  fromJid: string | null;
  toJid: string | null;
  direction: MsgDirection;
  type: MsgType;
  status: MsgStatus;
  body: string | null;
  caption: string | null;
  mediaUrl: string | null;
  mediaMime: string | null;
  mediaSize: number | null;
  mediaSha256: string | null;
  quotedWaId: string | null;
  reactionTo: string | null;
  errorCode: string | null;
  errorMsg: string | null;
  idemKey: string | null;
  timestamp: Date;
  createdAt: Date;
}

export interface IMessageRepo {
  create(input: CreateMessageInput): Promise<MessageRow>;
  findByIdemKey(sessionId: string, idemKey: string): Promise<MessageRow | null>;
  setSent(id: string, waId: string, ack: number): Promise<void>;
  setFailed(id: string, code: string, msg: string): Promise<void>;
  updateAck(sessionId: string, waId: string, ack: number): Promise<void>;
  list(input: {
    sessionId: string;
    chatId?: string;
    before?: Date;
    limit: number;
  }): Promise<MessageRow[]>;
}

export interface WebhookRow {
  id: string;
  sessionId: string;
  url: string;
  secret: string;
  events: string[];
  status: WebhookStatus;
  createdAt: Date;
}

export interface IWebhookRepo {
  create(input: {
    sessionId: string;
    url: string;
    secret: string;
    events: string[];
  }): Promise<WebhookRow>;
  list(sessionId: string): Promise<WebhookRow[]>;
  findById(id: string): Promise<WebhookRow | null>;
  findActiveForEvent(sessionId: string, event: string): Promise<WebhookRow[]>;
  update(id: string, patch: Partial<Pick<WebhookRow, 'url' | 'events' | 'status'>>): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface DeliveryRow {
  id: string;
  webhookId: string;
  event: string;
  payload: Record<string, unknown>;
  status: DeliveryStatus;
  attempts: number;
  lastError: string | null;
  responseCode: number | null;
  nextAttemptAt: Date | null;
  deliveredAt: Date | null;
  createdAt: Date;
}

export interface IWebhookDeliveryRepo {
  create(input: {
    webhookId: string;
    event: string;
    payload: Record<string, unknown>;
  }): Promise<DeliveryRow>;
  markSuccess(id: string, responseCode: number): Promise<void>;
  markFailed(id: string, attempts: number, error: string, nextAttemptAt: Date | null): Promise<void>;
  markDead(id: string, error: string): Promise<void>;
  listForWebhook(webhookId: string, limit: number): Promise<DeliveryRow[]>;
  findById(id: string): Promise<DeliveryRow | null>;
}

export interface IChatRepo {
  upsert(input: {
    sessionId: string;
    jid: string;
    name?: string | null;
    isGroup?: boolean;
    lastMsgAt?: Date;
  }): Promise<void>;
  list(sessionId: string): Promise<Array<{ sessionId: string; jid: string; name: string | null }>>;
  get(sessionId: string, jid: string): Promise<unknown | null>;
  setFlags(
    sessionId: string,
    jid: string,
    patch: Partial<{ archived: boolean; pinned: boolean; muted: boolean; unreadCount: number }>,
  ): Promise<void>;
  delete(sessionId: string, jid: string): Promise<void>;
}

export interface IContactRepo {
  upsert(input: {
    sessionId: string;
    jid: string;
    pushName?: string | null;
    isMyContact?: boolean;
    isBusiness?: boolean;
    picUrl?: string | null;
  }): Promise<void>;
}

export interface IGroupRepo {
  upsert(input: {
    sessionId: string;
    jid: string;
    subject?: string | null;
    description?: string | null;
    ownerJid?: string | null;
    participants?: Record<string, unknown>;
    inviteCode?: string | null;
  }): Promise<void>;
  get(sessionId: string, jid: string): Promise<unknown | null>;
}

export interface ILabelRepo {
  upsertMany(
    sessionId: string,
    labels: Array<{ waLabelId: string; name: string; color?: number }>,
  ): Promise<void>;
  list(sessionId: string): Promise<Array<{ id: string; waLabelId: string; name: string; color: number | null }>>;
  delete(sessionId: string, waLabelId: string): Promise<void>;
}

export interface IProductRepo {
  upsertMany(sessionId: string, products: Array<Record<string, unknown>>): Promise<void>;
  list(sessionId: string): Promise<Array<Record<string, unknown>>>;
}

export interface IOrderRepo {
  upsert(input: {
    sessionId: string;
    waOrderId: string;
    chatJid: string;
    total?: number | null;
    currency?: string | null;
    status?: string | null;
    items?: Record<string, unknown>;
  }): Promise<void>;
  list(sessionId: string): Promise<Array<Record<string, unknown>>>;
}

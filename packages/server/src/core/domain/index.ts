/**
 * Domain types — framework-free. Mirrored shape of Prisma models where it makes sense,
 * but decoupled so service layer never imports @prisma/client.
 */

export type SessionStatus =
  | 'DISCONNECTED'
  | 'PAIRING'
  | 'OPENING'
  | 'CONNECTED'
  | 'CONFLICT'
  | 'BANNED'
  | 'RATE_LIMITED';

export type MsgDirection = 'IN' | 'OUT';

export type MsgStatus = 'PENDING' | 'SENT' | 'DELIVERED' | 'READ' | 'PLAYED' | 'FAILED';

export type MsgType =
  | 'TEXT'
  | 'IMAGE'
  | 'VIDEO'
  | 'AUDIO'
  | 'PTT'
  | 'DOCUMENT'
  | 'STICKER'
  | 'LOCATION'
  | 'CONTACT'
  | 'REACTION'
  | 'POLL'
  | 'LIST'
  | 'BUTTONS'
  | 'SYSTEM';

export type WebhookStatus = 'ACTIVE' | 'PAUSED';

export type DeliveryStatus = 'PENDING' | 'SUCCESS' | 'FAILED' | 'DEAD';

export interface SessionRow {
  id: string;
  name: string;
  apiKey: string;
  status: SessionStatus;
  waJid: string | null;
  pushName: string | null;
  throttleMs: number;
  minuteCap: number;
  hourlyCap: number;
  dailyCap: number;
  recipientCooldownSec: number;
  warmupEnabled: boolean;
  warmupStartedAt: Date | null;
  warmupOverride: Record<string, number> | null;
  mimicryEnabled: boolean;
  jitterPct: number;
  pausedUntil: Date | null;
  pausedReason: string | null;
  meta: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Authn result attached to authenticated requests. */
export interface SessionContext {
  sessionId: string;
  sessionName: string;
  isMaster: boolean;
}

export interface DomainMessage {
  id: string;
  sessionId: string;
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
  timestamp: Date;
}

/** Recognised webhook event names. */
export type WebhookEvent =
  | 'message.received'
  | 'message.ack'
  | 'message.revoke'
  | 'message.edit'
  | 'message.reaction'
  | 'message.viewed'
  | 'chat.update'
  | 'presence.update'
  | 'group.participants_changed'
  | 'group.update'
  | 'call.incoming'
  | 'session.status'
  | 'session.warning'
  | 'order.payment_status'
  | 'status.sync'
  | 'campaign.started'
  | 'campaign.completed'
  | 'campaign.target.update'
  | 'optout.added'
  | 'optout.removed'
  | 'newsletter.created'
  | 'newsletter.message.received'
  | 'community.linked'
  | 'community.unlinked'
  | 'poll.vote'
  | 'media.processed'
  | 'session.rate_limited'
  | 'session.warmup_advanced'
  | 'session.guard_triggered'
  | 'session.banned';

export interface WebhookEnvelope<T = unknown> {
  id: string;
  event: WebhookEvent;
  sessionId: string;
  timestamp: string;
  data: T;
}

/** Domain-event payloads passed across the EventBus boundary. */
export interface DomainEvents {
  'message.received': { sessionId: string; message: DomainMessage };
  'message.ack': { sessionId: string; waId: string; ack: number; timestamp: Date };
  'message.revoke': { sessionId: string; waId: string };
  'message.edit': { sessionId: string; waId: string; body: string };
  'message.reaction': {
    sessionId: string;
    waId: string;
    reactionTo: string;
    emoji: string | null;
  };
  'chat.update': { sessionId: string; chatJid: string; patch: Record<string, unknown> };
  'presence.update': { sessionId: string; jid: string; state: string };
  'group.participants_changed': {
    sessionId: string;
    groupJid: string;
    action: 'add' | 'remove' | 'promote' | 'demote';
    participants: string[];
  };
  'group.update': { sessionId: string; groupJid: string; patch: Record<string, unknown> };
  'call.incoming': { sessionId: string; callId: string; fromJid: string; isVideo: boolean };
  'session.status': { sessionId: string; status: SessionStatus };
  'session.warning': { sessionId: string; reason: string };
  'order.payment_status': { sessionId: string; orderId: string; status: string };
  'status.sync': { sessionId: string; payload: Record<string, unknown> };
  'message.viewed': { sessionId: string; waId: string; viewedAt: Date };
  'campaign.started': { sessionId: string; campaignId: string };
  'campaign.completed': {
    sessionId: string;
    campaignId: string;
    totals: Record<string, number>;
  };
  'campaign.target.update': {
    sessionId: string;
    campaignId: string;
    targetId: string;
    status: string;
  };
  'optout.added': { sessionId: string; jid: string; source: string };
  'optout.removed': { sessionId: string; jid: string };
  'newsletter.created': { sessionId: string; jid: string };
  'newsletter.message.received': { sessionId: string; jid: string; waId: string };
  'community.linked': { sessionId: string; communityJid: string; groupJid: string };
  'community.unlinked': { sessionId: string; communityJid: string; groupJid: string };
  'poll.vote': {
    sessionId: string;
    pollWaId: string;
    voterJid: string;
    selectedIds: string[];
  };
  'media.processed': {
    sessionId: string;
    jobId: string;
    sourceRef: string;
    outputRef: string | null;
    kind: string;
    durationMs: number;
  };
  'session.rate_limited': {
    sessionId: string;
    bucket: 'minute' | 'hour' | 'day' | 'recipient';
    waitMs: number;
  };
  'session.warmup_advanced': { sessionId: string; day: number; cap: number };
  'session.guard_triggered': {
    sessionId: string;
    guard: 'burst_fail' | 'io_ratio';
    detail: Record<string, unknown>;
  };
  'session.banned': { sessionId: string; reason: string };
}

export type DomainEventName = keyof DomainEvents;

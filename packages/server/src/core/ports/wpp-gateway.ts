import type {
  DomainMessage,
  MsgType,
  SessionStatus,
  WebhookEvent,
} from '../domain/index.js';

/**
 * Wraps wppconnect. Service layer depends on this interface only.
 * Implementations: WppConnectGateway (real), FakeWppGateway (tests).
 */

export interface SendOptions {
  quotedWaId?: string;
  mentions?: string[];
}

export interface SendTextInput extends SendOptions {
  to: string;
  body: string;
}

export interface SendMediaInput extends SendOptions {
  to: string;
  type: 'image' | 'video' | 'audio' | 'ptt' | 'document' | 'sticker';
  bytes: Buffer;
  mimetype: string;
  filename?: string;
  caption?: string;
  isViewOnce?: boolean;
}

export interface SendLocationInput extends SendOptions {
  to: string;
  lat: number;
  lng: number;
  name?: string;
  address?: string;
}

export interface SendContactInput extends SendOptions {
  to: string;
  contacts: string[]; // wid jids
}

export interface SendReactionInput {
  to: string;
  waId: string;
  emoji: string | null;
}

export interface SendListInput extends SendOptions {
  to: string;
  buttonText: string;
  description: string;
  title?: string;
  footer?: string;
  sections: Array<{
    title: string;
    rows: Array<{ rowId: string; title: string; description?: string }>;
  }>;
}

export interface SendButtonsInput extends SendOptions {
  to: string;
  body: string;
  footer?: string;
  buttons: Array<{ id: string; text: string }>;
}

export interface SendPollInput extends SendOptions {
  to: string;
  name: string;
  choices: string[];
  selectableCount?: number;
}

export interface SendResult {
  waId: string;
  ack: number;
  timestamp: Date;
  type: MsgType;
}

export interface GroupCreateInput {
  subject: string;
  participants: string[];
}

export interface GroupParticipantsInput {
  groupJid: string;
  action: 'add' | 'remove' | 'promote' | 'demote';
  participants: string[];
}

export interface ProfileSetInput {
  name?: string;
  status?: string;
  pictureBytes?: Buffer;
}

export interface PresenceInput {
  to: string;
  state: 'available' | 'unavailable' | 'composing' | 'recording' | 'paused';
}

export interface LabelAssignInput {
  labelId: string;
  chatJid: string;
  add: boolean;
}

export interface StatusPostInput {
  type: 'text' | 'image' | 'video';
  body?: string;
  bytes?: Buffer;
  mimetype?: string;
  caption?: string;
}

export interface QrSnapshot {
  base64: string; // PNG base64 (without data: prefix)
  attempts: number;
  capturedAt: Date;
}

export type GatewayEventName =
  | 'message.received'
  | 'message.ack'
  | 'message.revoke'
  | 'message.edit'
  | 'message.reaction'
  | 'chat.update'
  | 'presence.update'
  | 'group.participants_changed'
  | 'group.update'
  | 'call.incoming'
  | 'session.status'
  | 'order.payment_status'
  | 'status.sync';

export type GatewayEventListener = (sessionId: string, payload: unknown) => void;

export interface IWppGateway {
  /** Lifecycle */
  start(sessionId: string): Promise<void>;
  stop(sessionId: string): Promise<void>;
  destroy(sessionId: string): Promise<void>;
  status(sessionId: string): SessionStatus;
  getQr(sessionId: string): QrSnapshot | null;
  has(sessionId: string): boolean;

  /** Messaging */
  sendText(sessionId: string, input: SendTextInput): Promise<SendResult>;
  sendMedia(sessionId: string, input: SendMediaInput): Promise<SendResult>;
  sendLocation(sessionId: string, input: SendLocationInput): Promise<SendResult>;
  sendContact(sessionId: string, input: SendContactInput): Promise<SendResult>;
  sendList(sessionId: string, input: SendListInput): Promise<SendResult>;
  sendButtons(sessionId: string, input: SendButtonsInput): Promise<SendResult>;
  sendPoll(sessionId: string, input: SendPollInput): Promise<SendResult>;
  sendReaction(sessionId: string, input: SendReactionInput): Promise<void>;
  editMessage(sessionId: string, waId: string, body: string): Promise<void>;
  deleteMessage(sessionId: string, waId: string, forEveryone: boolean): Promise<void>;
  markRead(sessionId: string, chatJid: string): Promise<void>;
  setPresence(sessionId: string, input: PresenceInput): Promise<void>;

  /** Chats */
  archiveChat(sessionId: string, jid: string, archive: boolean): Promise<void>;
  pinChat(sessionId: string, jid: string, pin: boolean): Promise<void>;
  muteChat(sessionId: string, jid: string, durationSec: number | null): Promise<void>;
  clearChat(sessionId: string, jid: string): Promise<void>;
  deleteChat(sessionId: string, jid: string): Promise<void>;

  /** Groups */
  createGroup(sessionId: string, input: GroupCreateInput): Promise<{ jid: string }>;
  groupParticipants(sessionId: string, input: GroupParticipantsInput): Promise<void>;
  groupSubject(sessionId: string, jid: string, subject: string): Promise<void>;
  groupPicture(sessionId: string, jid: string, bytes: Buffer): Promise<void>;
  groupRefreshInvite(sessionId: string, jid: string): Promise<{ code: string }>;
  groupLeave(sessionId: string, jid: string): Promise<void>;

  /** Profile */
  getProfile(sessionId: string): Promise<{ name: string; status: string; jid: string }>;
  setProfile(sessionId: string, input: ProfileSetInput): Promise<void>;

  /** Labels */
  listLabels(sessionId: string): Promise<Array<{ id: string; name: string; color?: number }>>;
  createLabel(sessionId: string, name: string, color?: number): Promise<{ id: string }>;
  deleteLabel(sessionId: string, labelId: string): Promise<void>;
  assignLabel(sessionId: string, input: LabelAssignInput): Promise<void>;

  /** Status / Stories */
  postStatus(sessionId: string, input: StatusPostInput): Promise<{ waId: string }>;

  /** Catalog (best-effort, may noop on non-business accounts) */
  listProducts(sessionId: string): Promise<Array<Record<string, unknown>>>;
  listOrders(sessionId: string): Promise<Array<Record<string, unknown>>>;

  /** Inbound media fetch (download bytes by waId) */
  downloadMedia(sessionId: string, waId: string): Promise<{ bytes: Buffer; mimetype: string }>;

  /** Subscribe to inbound events */
  on(event: GatewayEventName, listener: GatewayEventListener): void;
  off(event: GatewayEventName, listener: GatewayEventListener): void;
}

export type { DomainMessage, WebhookEvent };

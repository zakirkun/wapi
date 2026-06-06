import type { Message as WppMessage } from '@wppconnect-team/wppconnect';
import type { DomainMessage, MsgStatus, MsgType } from '../../core/domain/index.js';

const TYPE_MAP: Record<string, MsgType> = {
  chat: 'TEXT',
  text: 'TEXT',
  image: 'IMAGE',
  video: 'VIDEO',
  audio: 'AUDIO',
  ptt: 'PTT',
  document: 'DOCUMENT',
  sticker: 'STICKER',
  location: 'LOCATION',
  vcard: 'CONTACT',
  multi_vcard: 'CONTACT',
  reaction: 'REACTION',
  poll_creation: 'POLL',
  list: 'LIST',
  buttons_response: 'BUTTONS',
  list_response: 'LIST',
  notification_template: 'SYSTEM',
  e2e_notification: 'SYSTEM',
};

export function mapWppType(t: string | undefined): MsgType {
  if (!t) return 'SYSTEM';
  return TYPE_MAP[t] ?? 'SYSTEM';
}

export function mapAck(ack: number | undefined): MsgStatus {
  switch (ack) {
    case -1:
      return 'FAILED';
    case 0:
      return 'PENDING';
    case 1:
      return 'SENT';
    case 2:
      return 'DELIVERED';
    case 3:
      return 'READ';
    case 4:
      return 'PLAYED';
    default:
      return 'PENDING';
  }
}

export function jidString(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'object' && v !== null && '_serialized' in v) {
    return String((v as { _serialized: string })._serialized);
  }
  return null;
}

export function mapInboundMessage(
  sessionId: string,
  msg: WppMessage,
  mediaUrl: string | null,
  mediaSize: number | null,
  mediaSha256: string | null,
): DomainMessage {
  const chatId = jidString(msg.chatId) ?? '';
  return {
    id: '', // assigned by repo
    sessionId,
    waId: msg.id,
    chatId,
    fromJid: msg.from ?? jidString((msg as unknown as { author?: unknown }).author),
    toJid: msg.to ?? null,
    direction: msg.fromMe ? 'OUT' : 'IN',
    type: mapWppType(msg.type as unknown as string),
    status: mapAck(msg.ack),
    body: msg.body ?? null,
    caption: msg.caption ?? null,
    mediaUrl,
    mediaMime: msg.mimetype ?? null,
    mediaSize,
    mediaSha256,
    quotedWaId: (msg as unknown as { quotedMsgId?: string | null }).quotedMsgId ?? null,
    reactionTo: null,
    timestamp: new Date(((msg.timestamp ?? msg.t ?? Date.now() / 1000) as number) * 1000),
  };
}

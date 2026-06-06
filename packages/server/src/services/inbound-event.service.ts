import type { Logger } from 'pino';
import type {
  IChatRepo,
  IContactRepo,
  IEventBus,
  IMessageRepo,
  IWebhookQueue,
  IWppGateway,
} from '../core/ports/index.js';
import type { IMediaStore } from '../core/ports/media-store.js';
import type {
  ICommunityRepo,
  IMessageEditRepo,
  INewsletterRepo,
  IPollVoteRepo,
} from '../core/ports/v2-repos.js';
import { mapInboundMessage } from '../infra/wpp/event-mapper.js';
import { jidString } from '../infra/wpp/event-mapper.js';
import type { MediaPipelineService } from './media-pipeline.service.js';
import type { OptOutService } from './optout.service.js';

export interface InboundV2Deps {
  mediaPipeline: MediaPipelineService;
  optout: OptOutService;
  messageEdit: IMessageEditRepo;
  pollVote: IPollVoteRepo;
  newsletter: INewsletterRepo;
  community: ICommunityRepo;
  guard?: import('./guard.service.js').GuardService;
}

/**
 * Bridges raw gateway events into typed EventBus events, persistence, and webhook delivery.
 * Owns wiring between infra and application concerns.
 */
export class InboundEventService {
  private readonly mediaTypes = new Set(['IMAGE', 'VIDEO', 'AUDIO', 'PTT', 'DOCUMENT', 'STICKER']);

  constructor(
    private readonly gateway: IWppGateway,
    private readonly messageRepo: IMessageRepo,
    private readonly chatRepo: IChatRepo,
    private readonly contactRepo: IContactRepo,
    private readonly mediaStore: IMediaStore,
    private readonly webhookQueue: IWebhookQueue,
    private readonly eventBus: IEventBus,
    private readonly logger: Logger,
    private readonly v2: InboundV2Deps | null = null,
  ) {}

  attach(): void {
    this.gateway.on('message.received', async (sessionId, raw) => {
      try {
        await this.onMessage(sessionId, raw);
      } catch (err) {
        this.logger.warn({ sessionId, err }, 'inbound message handling failed');
      }
    });

    this.gateway.on('message.ack', (sessionId, payload) => {
      const p = payload as { waId: string; ack: number; timestamp: Date };
      this.messageRepo.updateAck(sessionId, p.waId, p.ack).catch(() => undefined);
      this.eventBus.emit('message.ack', { sessionId, ...p });
      this.webhookQueue
        .enqueue({
          sessionId,
          event: 'message.ack',
          payload: { waId: p.waId, ack: p.ack, timestamp: p.timestamp.toISOString() },
        })
        .catch(() => undefined);
    });

    this.gateway.on('session.status', (sessionId, payload) => {
      const p = payload as { status: import('../core/domain/index.js').SessionStatus };
      this.eventBus.emit('session.status', { sessionId, status: p.status });
      this.v2?.guard?.onSessionStatus(sessionId, p.status).catch(() => undefined);
      this.webhookQueue
        .enqueue({ sessionId, event: 'session.status', payload: { status: p.status } })
        .catch(() => undefined);
    });

    this.gateway.on('group.participants_changed', (sessionId, payload) => {
      const p = payload as {
        groupJid: string;
        action: 'add' | 'remove' | 'promote' | 'demote';
        participants: string[];
      };
      this.eventBus.emit('group.participants_changed', { sessionId, ...p });
      this.webhookQueue
        .enqueue({ sessionId, event: 'group.participants_changed', payload: p })
        .catch(() => undefined);
    });

    this.gateway.on('call.incoming', (sessionId, payload) => {
      const p = payload as { callId: string; fromJid: string; isVideo: boolean };
      this.eventBus.emit('call.incoming', { sessionId, ...p });
      this.webhookQueue
        .enqueue({ sessionId, event: 'call.incoming', payload: p })
        .catch(() => undefined);
    });
  }

  private async onMessage(sessionId: string, raw: unknown): Promise<void> {
    const r = raw as { msg: import('@wppconnect-team/wppconnect').Message };
    const msg = r.msg;
    if (!msg) return;

    let mediaUrl: string | null = null;
    let mediaSize: number | null = null;
    let mediaSha256: string | null = null;
    let mediaRefId: string | null = null;
    let mediaMime: string | null = null;

    const type = msgType(msg);
    if (this.mediaTypes.has(type)) {
      try {
        const dl = await this.gateway.downloadMedia(sessionId, msg.id);
        const ref = await this.mediaStore.put({
          sessionId,
          bytes: dl.bytes,
          mimetype: dl.mimetype,
        });
        mediaUrl = ref.url;
        mediaSize = ref.size;
        mediaSha256 = ref.sha256;
        mediaRefId = ref.id;
        mediaMime = ref.mimetype;
      } catch (err) {
        this.logger.warn({ sessionId, waId: msg.id, err }, 'media download failed');
      }
    }

    const dm = mapInboundMessage(sessionId, msg, mediaUrl, mediaSize, mediaSha256);

    const row = await this.messageRepo.create({
      sessionId,
      waId: dm.waId ?? null,
      chatId: dm.chatId,
      fromJid: dm.fromJid,
      toJid: dm.toJid,
      direction: dm.direction,
      type: dm.type,
      status: dm.status,
      body: dm.body,
      caption: dm.caption,
      mediaUrl: dm.mediaUrl,
      mediaMime: dm.mediaMime,
      mediaSize: dm.mediaSize,
      mediaSha256: dm.mediaSha256,
      quotedWaId: dm.quotedWaId,
      reactionTo: dm.reactionTo,
      timestamp: dm.timestamp,
    });

    // v2: opt-out keyword auto-add on inbound text from contacts (not groups, not self)
    if (
      this.v2 &&
      dm.direction === 'IN' &&
      !msg.isGroupMsg &&
      dm.body &&
      dm.fromJid
    ) {
      this.v2.optout
        .matchInbound(sessionId, dm.fromJid, dm.body)
        .catch(() => undefined);
    }

    // v2: media pipeline enqueue
    if (this.v2 && mediaRefId && mediaMime) {
      this.v2.mediaPipeline
        .onInbound({
          sessionId,
          sourceRef: mediaRefId,
          mimetype: mediaMime,
          messageId: row.id,
        })
        .catch(() => undefined);
    }

    await this.chatRepo
      .upsert({
        sessionId,
        jid: dm.chatId,
        name: msg.notifyName ?? null,
        isGroup: !!msg.isGroupMsg,
        lastMsgAt: dm.timestamp,
      })
      .catch(() => undefined);

    if (dm.fromJid) {
      const senderJid = jidString(msg.sender as unknown) ?? dm.fromJid;
      const sender = msg.sender as { pushname?: string; isMyContact?: boolean; isBusiness?: boolean } | undefined;
      this.contactRepo
        .upsert({
          sessionId,
          jid: senderJid,
          pushName: sender?.pushname ?? msg.notifyName ?? null,
          isMyContact: !!sender?.isMyContact,
          isBusiness: !!sender?.isBusiness,
        })
        .catch(() => undefined);
    }

    this.eventBus.emit('message.received', { sessionId, message: { ...dm, id: row.id } });

    // anti-ban: feed I/O ratio counter for inbound
    if (this.v2?.guard && dm.direction === 'IN') {
      this.v2.guard.reportInbound(sessionId).catch(() => undefined);
    }

    await this.webhookQueue.enqueue({
      sessionId,
      event: 'message.received',
      payload: {
        id: row.id,
        waId: row.waId,
        chatId: row.chatId,
        fromJid: row.fromJid,
        type: row.type,
        body: row.body,
        caption: row.caption,
        mediaUrl: row.mediaUrl,
        mediaMime: row.mediaMime,
        mediaSize: row.mediaSize,
        timestamp: row.timestamp.toISOString(),
      },
    });
  }
}

function msgType(msg: import('@wppconnect-team/wppconnect').Message): string {
  return String((msg as unknown as { type?: string }).type ?? 'TEXT').toUpperCase();
}

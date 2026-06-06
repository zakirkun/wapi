import type { Message, PrismaClient } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type {
  CreateMessageInput,
  IMessageRepo,
  MessageRow,
} from '../../core/ports/repos.js';
import type { MsgDirection, MsgStatus, MsgType } from '../../core/domain/index.js';

function toRow(m: Message): MessageRow {
  return {
    id: m.id,
    sessionId: m.sessionId,
    waId: m.waId,
    chatId: m.chatId,
    fromJid: m.fromJid,
    toJid: m.toJid,
    direction: m.direction as MsgDirection,
    type: m.type as MsgType,
    status: m.status as MsgStatus,
    body: m.body,
    caption: m.caption,
    mediaUrl: m.mediaUrl,
    mediaMime: m.mediaMime,
    mediaSize: m.mediaSize,
    mediaSha256: m.mediaSha256,
    quotedWaId: m.quotedWaId,
    reactionTo: m.reactionTo,
    errorCode: m.errorCode,
    errorMsg: m.errorMsg,
    idemKey: m.idemKey,
    timestamp: m.timestamp,
    createdAt: m.createdAt,
  };
}

export class PrismaMessageRepo implements IMessageRepo {
  constructor(private readonly db: PrismaClient) {}

  async create(input: CreateMessageInput): Promise<MessageRow> {
    const row = await this.db.message.create({
      data: {
        sessionId: input.sessionId,
        waId: input.waId ?? null,
        chatId: input.chatId,
        fromJid: input.fromJid ?? null,
        toJid: input.toJid ?? null,
        direction: input.direction,
        type: input.type,
        status: input.status ?? 'PENDING',
        body: input.body ?? null,
        caption: input.caption ?? null,
        mediaUrl: input.mediaUrl ?? null,
        mediaMime: input.mediaMime ?? null,
        mediaSize: input.mediaSize ?? null,
        mediaSha256: input.mediaSha256 ?? null,
        quotedWaId: input.quotedWaId ?? null,
        reactionTo: input.reactionTo ?? null,
        raw: input.raw === undefined || input.raw === null ? Prisma.JsonNull : (input.raw as Prisma.InputJsonValue),
        idemKey: input.idemKey ?? null,
        timestamp: input.timestamp,
      },
    });
    return toRow(row);
  }

  async findByIdemKey(sessionId: string, idemKey: string): Promise<MessageRow | null> {
    const row = await this.db.message.findUnique({
      where: { sessionId_idemKey: { sessionId, idemKey } },
    });
    return row ? toRow(row) : null;
  }

  async setSent(id: string, waId: string, ack: number): Promise<void> {
    await this.db.message.update({
      where: { id },
      data: { waId, status: ackToStatus(ack, 'SENT') },
    });
  }

  async setFailed(id: string, code: string, msg: string): Promise<void> {
    await this.db.message.update({
      where: { id },
      data: { status: 'FAILED', errorCode: code, errorMsg: msg },
    });
  }

  async updateAck(sessionId: string, waId: string, ack: number): Promise<void> {
    await this.db.message.updateMany({
      where: { sessionId, waId },
      data: { status: ackToStatus(ack, 'SENT') },
    });
  }

  async list(input: {
    sessionId: string;
    chatId?: string;
    before?: Date;
    limit: number;
  }): Promise<MessageRow[]> {
    const rows = await this.db.message.findMany({
      where: {
        sessionId: input.sessionId,
        ...(input.chatId ? { chatId: input.chatId } : {}),
        ...(input.before ? { timestamp: { lt: input.before } } : {}),
      },
      orderBy: { timestamp: 'desc' },
      take: input.limit,
    });
    return rows.map(toRow);
  }
}

function ackToStatus(ack: number, fallback: MsgStatus): MsgStatus {
  // wppconnect ACK values: -1 ERR, 0 PENDING, 1 SERVER, 2 DEVICE (delivered), 3 READ, 4 PLAYED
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
      return fallback;
  }
}

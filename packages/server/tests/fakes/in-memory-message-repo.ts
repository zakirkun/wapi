import type {
  CreateMessageInput,
  IMessageRepo,
  MessageRow,
} from '../../src/core/ports/repos.js';

export class InMemoryMessageRepo implements IMessageRepo {
  readonly rows: MessageRow[] = [];
  private nextId = 1;

  async create(input: CreateMessageInput): Promise<MessageRow> {
    const row: MessageRow = {
      id: `m${this.nextId++}`,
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
      errorCode: null,
      errorMsg: null,
      idemKey: input.idemKey ?? null,
      timestamp: input.timestamp,
      createdAt: new Date(),
    };
    this.rows.push(row);
    return row;
  }

  async findByIdemKey(sessionId: string, idemKey: string): Promise<MessageRow | null> {
    return this.rows.find((r) => r.sessionId === sessionId && r.idemKey === idemKey) ?? null;
  }

  async setSent(id: string, waId: string, _ack: number): Promise<void> {
    const row = this.rows.find((r) => r.id === id);
    if (row) {
      row.waId = waId;
      row.status = 'SENT';
    }
  }

  async setFailed(id: string, code: string, msg: string): Promise<void> {
    const row = this.rows.find((r) => r.id === id);
    if (row) {
      row.status = 'FAILED';
      row.errorCode = code;
      row.errorMsg = msg;
    }
  }

  async updateAck(sessionId: string, waId: string, ack: number): Promise<void> {
    const row = this.rows.find((r) => r.sessionId === sessionId && r.waId === waId);
    if (row) row.status = ack === 3 ? 'READ' : ack === 2 ? 'DELIVERED' : 'SENT';
  }

  async list(input: {
    sessionId: string;
    chatId?: string;
    before?: Date;
    limit: number;
  }): Promise<MessageRow[]> {
    return this.rows
      .filter(
        (r) =>
          r.sessionId === input.sessionId &&
          (!input.chatId || r.chatId === input.chatId) &&
          (!input.before || r.timestamp < input.before),
      )
      .slice(-input.limit)
      .reverse();
  }
}

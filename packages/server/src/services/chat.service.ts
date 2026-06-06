import type { IChatRepo, IWppGateway } from '../core/ports/index.js';

export class ChatService {
  constructor(
    private readonly repo: IChatRepo,
    private readonly gateway: IWppGateway,
  ) {}

  list(sessionId: string): ReturnType<IChatRepo['list']> {
    return this.repo.list(sessionId);
  }

  get(sessionId: string, jid: string): ReturnType<IChatRepo['get']> {
    return this.repo.get(sessionId, jid);
  }

  async archive(sessionId: string, jid: string, archive: boolean): Promise<void> {
    await this.gateway.archiveChat(sessionId, jid, archive);
    await this.repo.setFlags(sessionId, jid, { archived: archive });
  }

  async pin(sessionId: string, jid: string, pin: boolean): Promise<void> {
    await this.gateway.pinChat(sessionId, jid, pin);
    await this.repo.setFlags(sessionId, jid, { pinned: pin });
  }

  async mute(sessionId: string, jid: string, durationSec: number | null): Promise<void> {
    await this.gateway.muteChat(sessionId, jid, durationSec);
    await this.repo.setFlags(sessionId, jid, { muted: durationSec !== null });
  }

  async clear(sessionId: string, jid: string): Promise<void> {
    await this.gateway.clearChat(sessionId, jid);
  }

  async delete(sessionId: string, jid: string): Promise<void> {
    await this.gateway.deleteChat(sessionId, jid);
    await this.repo.delete(sessionId, jid);
  }
}

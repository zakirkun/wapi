import type { IGroupRepo, IWppGateway } from '../core/ports/index.js';
import type {
  GroupCreateInput,
  GroupParticipantsInput,
} from '../core/ports/wpp-gateway.js';

export class GroupService {
  constructor(
    private readonly repo: IGroupRepo,
    private readonly gateway: IWppGateway,
  ) {}

  async create(sessionId: string, input: GroupCreateInput): Promise<{ jid: string }> {
    const r = await this.gateway.createGroup(sessionId, input);
    await this.repo.upsert({
      sessionId,
      jid: r.jid,
      subject: input.subject,
      participants: { list: input.participants },
    });
    return r;
  }

  get(sessionId: string, jid: string): ReturnType<IGroupRepo['get']> {
    return this.repo.get(sessionId, jid);
  }

  participants(sessionId: string, input: GroupParticipantsInput): Promise<void> {
    return this.gateway.groupParticipants(sessionId, input);
  }

  async setSubject(sessionId: string, jid: string, subject: string): Promise<void> {
    await this.gateway.groupSubject(sessionId, jid, subject);
    await this.repo.upsert({ sessionId, jid, subject });
  }

  setPicture(sessionId: string, jid: string, bytes: Buffer): Promise<void> {
    return this.gateway.groupPicture(sessionId, jid, bytes);
  }

  async refreshInvite(sessionId: string, jid: string): Promise<{ code: string }> {
    const r = await this.gateway.groupRefreshInvite(sessionId, jid);
    await this.repo.upsert({ sessionId, jid, inviteCode: r.code });
    return r;
  }

  leave(sessionId: string, jid: string): Promise<void> {
    return this.gateway.groupLeave(sessionId, jid);
  }
}

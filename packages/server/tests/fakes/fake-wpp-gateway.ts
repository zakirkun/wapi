import type {
  GatewayEventListener,
  GatewayEventName,
  GroupCreateInput,
  GroupParticipantsInput,
  IWppGateway,
  LabelAssignInput,
  PresenceInput,
  ProfileSetInput,
  QrSnapshot,
  SendButtonsInput,
  SendContactInput,
  SendListInput,
  SendLocationInput,
  SendMediaInput,
  SendPollInput,
  SendReactionInput,
  SendResult,
  SendTextInput,
  StatusPostInput,
} from '../../src/core/ports/wpp-gateway.js';
import type { SessionStatus } from '../../src/core/domain/index.js';

export interface RecordedSend {
  type: string;
  sessionId: string;
  args: unknown;
}

export class FakeWppGateway implements IWppGateway {
  readonly sent: RecordedSend[] = [];
  readonly listeners = new Map<string, Set<GatewayEventListener>>();
  readonly statuses = new Map<string, SessionStatus>();
  readonly qrs = new Map<string, QrSnapshot>();
  nextResult: SendResult = {
    waId: 'WAID-FAKE',
    ack: 1,
    timestamp: new Date('2024-01-01T00:00:00Z'),
    type: 'TEXT',
  };

  setStatus(sessionId: string, status: SessionStatus): void {
    this.statuses.set(sessionId, status);
    this.fire('session.status', sessionId, { status });
  }

  has(sessionId: string): boolean {
    return this.statuses.has(sessionId);
  }
  status(sessionId: string): SessionStatus {
    return this.statuses.get(sessionId) ?? 'DISCONNECTED';
  }
  getQr(sessionId: string): QrSnapshot | null {
    return this.qrs.get(sessionId) ?? null;
  }
  on(event: GatewayEventName, listener: GatewayEventListener): void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(listener);
  }
  off(event: GatewayEventName, listener: GatewayEventListener): void {
    this.listeners.get(event)?.delete(listener);
  }
  fire(event: GatewayEventName, sessionId: string, payload: unknown): void {
    for (const l of this.listeners.get(event) ?? []) l(sessionId, payload);
  }

  async start(sessionId: string): Promise<void> {
    this.statuses.set(sessionId, 'CONNECTED');
    this.fire('session.status', sessionId, { status: 'CONNECTED' });
  }
  async stop(sessionId: string): Promise<void> {
    this.statuses.delete(sessionId);
  }
  async destroy(sessionId: string): Promise<void> {
    this.statuses.delete(sessionId);
    this.qrs.delete(sessionId);
  }

  private record<T extends string>(type: T, sessionId: string, args: unknown): SendResult {
    this.sent.push({ type, sessionId, args });
    return this.nextResult;
  }

  async sendText(sessionId: string, input: SendTextInput): Promise<SendResult> {
    return this.record('text', sessionId, input);
  }
  async sendMedia(sessionId: string, input: SendMediaInput): Promise<SendResult> {
    return this.record('media', sessionId, { ...input, bytes: `<${input.bytes.length}B>` });
  }
  async sendLocation(sessionId: string, input: SendLocationInput): Promise<SendResult> {
    return this.record('location', sessionId, input);
  }
  async sendContact(sessionId: string, input: SendContactInput): Promise<SendResult> {
    return this.record('contact', sessionId, input);
  }
  async sendList(sessionId: string, input: SendListInput): Promise<SendResult> {
    return this.record('list', sessionId, input);
  }
  async sendButtons(sessionId: string, input: SendButtonsInput): Promise<SendResult> {
    return this.record('buttons', sessionId, input);
  }
  async sendPoll(sessionId: string, input: SendPollInput): Promise<SendResult> {
    return this.record('poll', sessionId, input);
  }
  async sendReaction(sessionId: string, input: SendReactionInput): Promise<void> {
    this.record('reaction', sessionId, input);
  }
  async editMessage(sessionId: string, waId: string, body: string): Promise<void> {
    this.record('edit', sessionId, { waId, body });
  }
  async deleteMessage(sessionId: string, waId: string, forEveryone: boolean): Promise<void> {
    this.record('delete', sessionId, { waId, forEveryone });
  }
  async markRead(sessionId: string, chatJid: string): Promise<void> {
    this.record('read', sessionId, { chatJid });
  }
  async setPresence(sessionId: string, input: PresenceInput): Promise<void> {
    this.record('presence', sessionId, input);
  }
  async archiveChat(sessionId: string, jid: string, archive: boolean): Promise<void> {
    this.record('archive', sessionId, { jid, archive });
  }
  async pinChat(sessionId: string, jid: string, pin: boolean): Promise<void> {
    this.record('pin', sessionId, { jid, pin });
  }
  async muteChat(sessionId: string, jid: string, durationSec: number | null): Promise<void> {
    this.record('mute', sessionId, { jid, durationSec });
  }
  async clearChat(sessionId: string, jid: string): Promise<void> {
    this.record('clear', sessionId, { jid });
  }
  async deleteChat(sessionId: string, jid: string): Promise<void> {
    this.record('deleteChat', sessionId, { jid });
  }
  async createGroup(sessionId: string, input: GroupCreateInput): Promise<{ jid: string }> {
    this.record('group.create', sessionId, input);
    return { jid: 'group@g.us' };
  }
  async groupParticipants(sessionId: string, input: GroupParticipantsInput): Promise<void> {
    this.record('group.participants', sessionId, input);
  }
  async groupSubject(sessionId: string, jid: string, subject: string): Promise<void> {
    this.record('group.subject', sessionId, { jid, subject });
  }
  async groupPicture(sessionId: string, jid: string, bytes: Buffer): Promise<void> {
    this.record('group.picture', sessionId, { jid, size: bytes.length });
  }
  async groupRefreshInvite(sessionId: string, jid: string): Promise<{ code: string }> {
    this.record('group.invite', sessionId, { jid });
    return { code: 'INV1' };
  }
  async groupLeave(sessionId: string, jid: string): Promise<void> {
    this.record('group.leave', sessionId, { jid });
  }
  async getProfile(_sessionId: string): Promise<{ name: string; status: string; jid: string }> {
    return { name: 'fake', status: '', jid: '111@c.us' };
  }
  async setProfile(sessionId: string, input: ProfileSetInput): Promise<void> {
    this.record('profile.set', sessionId, { ...input, pictureBytes: input.pictureBytes ? '<bytes>' : undefined });
  }
  async listLabels(_sessionId: string): Promise<Array<{ id: string; name: string; color?: number }>> {
    return [];
  }
  async createLabel(sessionId: string, name: string, color?: number): Promise<{ id: string }> {
    this.record('label.create', sessionId, { name, color });
    return { id: 'lbl1' };
  }
  async deleteLabel(sessionId: string, labelId: string): Promise<void> {
    this.record('label.delete', sessionId, { labelId });
  }
  async assignLabel(sessionId: string, input: LabelAssignInput): Promise<void> {
    this.record('label.assign', sessionId, input);
  }
  async postStatus(sessionId: string, input: StatusPostInput): Promise<{ waId: string }> {
    this.record('status.post', sessionId, { ...input, bytes: input.bytes ? '<bytes>' : undefined });
    return { waId: 'STATUS1' };
  }
  async listProducts(_sessionId: string): Promise<Array<Record<string, unknown>>> {
    return [];
  }
  async listOrders(_sessionId: string): Promise<Array<Record<string, unknown>>> {
    return [];
  }
  async downloadMedia(_sessionId: string, _waId: string): Promise<{ bytes: Buffer; mimetype: string }> {
    return { bytes: Buffer.from('media'), mimetype: 'application/octet-stream' };
  }
}

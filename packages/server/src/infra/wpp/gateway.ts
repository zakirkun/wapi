import { create as createWpp, type Whatsapp } from '@wppconnect-team/wppconnect';
import { EventEmitter } from 'node:events';
import type { Logger } from 'pino';
import { AppError } from '../../core/errors.js';
import type {
  GatewayEventListener,
  GatewayEventName,
  IWppGateway,
  GroupCreateInput,
  GroupParticipantsInput,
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
} from '../../core/ports/wpp-gateway.js';
import type { SessionStatus } from '../../core/domain/index.js';
import type { ISessionTokenRepo } from '../../core/ports/repos.js';
import { PgTokenStore } from './pg-token-store.js';
import { SessionManager } from './session-manager.js';
import { ThrottleRegistry } from './throttle.js';
import { mapInboundMessage } from './event-mapper.js';

export interface WppGatewayDeps {
  tokenRepo: ISessionTokenRepo;
  logger: Logger;
  chromiumPath?: string;
  chromiumProfilesDir: string;
  headless: boolean;
  defaultThrottleMs: number;
}

const RETRYABLE = /(timeout|network|ETIMEDOUT|ECONNRESET|ECONNREFUSED|TimeoutError)/i;

export class WppConnectGateway implements IWppGateway {
  private readonly emitter = new EventEmitter();
  private readonly tokenStore: PgTokenStore;
  private readonly sessions: SessionManager;
  private readonly throttle = new ThrottleRegistry();

  constructor(private readonly deps: WppGatewayDeps) {
    this.tokenStore = new PgTokenStore(deps.tokenRepo);
    this.sessions = new SessionManager(deps.logger);
    this.emitter.setMaxListeners(100);
  }

  has(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  status(sessionId: string): SessionStatus {
    return this.sessions.getStatus(sessionId);
  }

  getQr(sessionId: string): QrSnapshot | null {
    return this.sessions.getQr(sessionId);
  }

  on(event: GatewayEventName, listener: GatewayEventListener): void {
    this.emitter.on(event, listener);
  }

  off(event: GatewayEventName, listener: GatewayEventListener): void {
    this.emitter.off(event, listener);
  }

  configureThrottle(sessionId: string, intervalMs: number): void {
    this.throttle.configure(sessionId, intervalMs);
  }

  async start(sessionId: string): Promise<void> {
    if (this.sessions.has(sessionId)) return;
    const log = this.deps.logger.child({ sessionId });
    this.throttle.configure(sessionId, this.deps.defaultThrottleMs);

    log.info('starting wpp client');
    const client = await createWpp({
      session: sessionId,
      tokenStore: this.tokenStore,
      headless: this.deps.headless,
      logQR: false,
      disableWelcome: true,
      updatesLog: false,
      autoClose: 0, // never auto-close on QR
      puppeteerOptions: {
        userDataDir: `${this.deps.chromiumProfilesDir}/${sessionId}`,
        ...(this.deps.chromiumPath ? { executablePath: this.deps.chromiumPath } : {}),
      },
      catchQR: (qr, _asciiQR, attempts) => {
        const snap: QrSnapshot = {
          base64: qr.replace(/^data:image\/png;base64,/, ''),
          attempts,
          capturedAt: new Date(),
        };
        this.sessions.setQr(sessionId, snap);
        this.sessions.setStatus(sessionId, 'PAIRING');
        this.emitter.emit('session.status', sessionId, { status: 'PAIRING' });
      },
      statusFind: (statusSession) => {
        const s = mapStatus(statusSession);
        if (s) {
          this.sessions.setStatus(sessionId, s);
          this.emitter.emit('session.status', sessionId, { status: s });
        }
      },
    });

    this.sessions.set({
      sessionId,
      client,
      status: 'OPENING',
      qr: this.sessions.getQr(sessionId),
      lastEventAt: new Date(),
    });

    this.subscribe(sessionId, client);

    // Once client object exists & not in PAIRING, fetch host info to set CONNECTED.
    try {
      const isAuth = await client.isAuthenticated();
      if (isAuth) {
        this.sessions.setStatus(sessionId, 'CONNECTED');
        this.sessions.setQr(sessionId, null);
        this.emitter.emit('session.status', sessionId, { status: 'CONNECTED' });
      }
    } catch (err) {
      log.warn({ err }, 'isAuthenticated check failed');
    }
  }

  async stop(sessionId: string): Promise<void> {
    const r = this.sessions.get(sessionId);
    if (!r) return;
    try {
      await r.client.close();
    } catch (err) {
      this.deps.logger.warn({ sessionId, err }, 'wpp close failed');
    }
    this.sessions.remove(sessionId);
    this.throttle.remove(sessionId);
  }

  async destroy(sessionId: string): Promise<void> {
    await this.stop(sessionId);
    await this.deps.tokenRepo.remove(sessionId).catch(() => undefined);
  }

  async closeAll(): Promise<void> {
    await this.sessions.closeAll();
  }

  // ─── Messaging ───────────────────────────────────────────────────────────

  sendText(sessionId: string, input: SendTextInput): Promise<SendResult> {
    return this.runSend(sessionId, async (client) => {
      const r = await client.sendText(input.to, input.body, {
        quotedMsg: input.quotedWaId,
        mentionedList: input.mentions,
      } as never);
      return toSendResult(r, 'TEXT');
    });
  }

  sendMedia(sessionId: string, input: SendMediaInput): Promise<SendResult> {
    return this.runSend(sessionId, async (client) => {
      const dataUrl = `data:${input.mimetype};base64,${input.bytes.toString('base64')}`;
      const r = await client.sendFile(input.to, dataUrl, {
        type: input.type as never,
        caption: input.caption,
        filename: input.filename,
        mimetype: input.mimetype,
        isViewOnce: input.isViewOnce,
        quotedMsg: input.quotedWaId,
      } as never);
      return toSendResult(r, mediaTypeToMsgType(input.type));
    });
  }

  sendLocation(sessionId: string, input: SendLocationInput): Promise<SendResult> {
    return this.runSend(sessionId, async (client) => {
      const r = await client.sendLocation(
        input.to,
        { lat: String(input.lat), lng: String(input.lng), title: input.name ?? input.address ?? '' } as never,
      );
      return toSendResult(r, 'LOCATION');
    });
  }

  sendContact(sessionId: string, input: SendContactInput): Promise<SendResult> {
    return this.runSend(sessionId, async (client) => {
      const r = await client.sendContactVcard(input.to, input.contacts as never, '');
      return toSendResult(r, 'CONTACT');
    });
  }

  sendList(sessionId: string, input: SendListInput): Promise<SendResult> {
    return this.runSend(sessionId, async (client) => {
      const r = await client.sendListMessage(input.to, {
        buttonText: input.buttonText,
        description: input.description,
        title: input.title,
        footer: input.footer,
        sections: input.sections,
      } as never);
      return toSendResult(r, 'LIST');
    });
  }

  sendButtons(sessionId: string, input: SendButtonsInput): Promise<SendResult> {
    return this.runSend(sessionId, async (client) => {
      // wppconnect buttons via sendText w/ buttons option (depends on WA version)
      const r = await client.sendText(input.to, input.body, {
        useTemplateButtons: true,
        buttons: input.buttons,
        footer: input.footer,
      } as never);
      return toSendResult(r, 'BUTTONS');
    });
  }

  sendPoll(sessionId: string, input: SendPollInput): Promise<SendResult> {
    return this.runSend(sessionId, async (client) => {
      const r = await (client as unknown as {
        sendPollCreation: (to: string, name: string, choices: string[], options?: unknown) => Promise<unknown>;
      }).sendPollCreation(input.to, input.name, input.choices, {
        selectableCount: input.selectableCount ?? 1,
      });
      return toSendResult(r, 'POLL');
    });
  }

  sendReaction(sessionId: string, input: SendReactionInput): Promise<void> {
    return this.runVoid(sessionId, async (client) => {
      await client.sendReactionToMessage(input.waId, input.emoji ?? '');
    });
  }

  editMessage(sessionId: string, waId: string, body: string): Promise<void> {
    return this.runVoid(sessionId, async (client) => {
      await (client as unknown as {
        editMessage: (id: string, body: string) => Promise<void>;
      }).editMessage(waId, body);
    });
  }

  deleteMessage(sessionId: string, waId: string, forEveryone: boolean): Promise<void> {
    return this.runVoid(sessionId, async (client) => {
      const m = await client.getMessageById(waId);
      const chatId = (m && (m as { chatId?: { _serialized?: string } }).chatId?._serialized) ?? '';
      await client.deleteMessage(chatId, waId, false, forEveryone);
    });
  }

  markRead(sessionId: string, chatJid: string): Promise<void> {
    return this.runVoid(sessionId, async (client) => {
      await client.sendSeen(chatJid);
    });
  }

  setPresence(sessionId: string, input: PresenceInput): Promise<void> {
    return this.runVoid(sessionId, async (client) => {
      switch (input.state) {
        case 'composing':
          await client.startTyping(input.to);
          return;
        case 'recording':
          await client.startRecording(input.to);
          return;
        case 'paused':
        case 'available':
        case 'unavailable':
          await client.stopTyping(input.to).catch(() => undefined);
          return;
      }
    });
  }

  // ─── Chats ───────────────────────────────────────────────────────────────

  archiveChat(sessionId: string, jid: string, archive: boolean): Promise<void> {
    return this.runVoid(sessionId, (c) => c.archiveChat(jid, archive).then(() => undefined));
  }
  pinChat(sessionId: string, jid: string, pin: boolean): Promise<void> {
    return this.runVoid(sessionId, (c) => c.pinChat(jid, pin).then(() => undefined));
  }
  muteChat(sessionId: string, jid: string, durationSec: number | null): Promise<void> {
    return this.runVoid(sessionId, async (c) => {
      if (durationSec === null) {
        await (c as unknown as { unmute: (jid: string) => Promise<void> }).unmute(jid);
      } else {
        await (c as unknown as { muteChat: (jid: string, durationSec: number) => Promise<void> })
          .muteChat(jid, durationSec);
      }
    });
  }
  clearChat(sessionId: string, jid: string): Promise<void> {
    return this.runVoid(sessionId, (c) => c.clearChat(jid).then(() => undefined));
  }
  deleteChat(sessionId: string, jid: string): Promise<void> {
    return this.runVoid(sessionId, (c) => c.deleteChat(jid).then(() => undefined));
  }

  // ─── Groups ──────────────────────────────────────────────────────────────

  async createGroup(sessionId: string, input: GroupCreateInput): Promise<{ jid: string }> {
    const r = await this.runSend(sessionId, async (c) => {
      const res = await c.createGroup(input.subject, input.participants);
      return res as unknown as { gid?: { _serialized?: string } };
    });
    const jid = (r as unknown as { gid?: { _serialized?: string } }).gid?._serialized ?? '';
    if (!jid) throw AppError.wppInternal('group creation returned no id');
    return { jid };
  }

  groupParticipants(sessionId: string, input: GroupParticipantsInput): Promise<void> {
    return this.runVoid(sessionId, async (c) => {
      switch (input.action) {
        case 'add':
          await c.addParticipant(input.groupJid, input.participants);
          return;
        case 'remove':
          await c.removeParticipant(input.groupJid, input.participants);
          return;
        case 'promote':
          await c.promoteParticipant(input.groupJid, input.participants);
          return;
        case 'demote':
          await c.demoteParticipant(input.groupJid, input.participants);
          return;
      }
    });
  }

  groupSubject(sessionId: string, jid: string, subject: string): Promise<void> {
    return this.runVoid(sessionId, (c) => c.setGroupSubject(jid, subject).then(() => undefined));
  }

  groupPicture(sessionId: string, jid: string, bytes: Buffer): Promise<void> {
    return this.runVoid(sessionId, async (c) => {
      const dataUrl = `data:image/jpeg;base64,${bytes.toString('base64')}`;
      await (c as unknown as { setGroupImage: (jid: string, b64: string) => Promise<void> }).setGroupImage(
        jid,
        dataUrl,
      );
    });
  }

  async groupRefreshInvite(sessionId: string, jid: string): Promise<{ code: string }> {
    return this.runSend(sessionId, async (c) => {
      const link = await (c as unknown as {
        revokeGroupInviteLink: (jid: string) => Promise<string>;
      }).revokeGroupInviteLink(jid);
      const code = String(link).split('/').pop() ?? '';
      return { code };
    });
  }

  groupLeave(sessionId: string, jid: string): Promise<void> {
    return this.runVoid(sessionId, (c) => c.leaveGroup(jid).then(() => undefined));
  }

  // ─── Profile ─────────────────────────────────────────────────────────────

  async getProfile(sessionId: string): Promise<{ name: string; status: string; jid: string }> {
    return this.runSend(sessionId, async (c) => {
      const wid = await c.getWid();
      const status = await c
        .getStatus(wid)
        .then((s) => (s as { status?: string }).status ?? '')
        .catch(() => '');
      const me = await c.getHostDevice();
      return { name: (me as { pushname?: string }).pushname ?? '', status, jid: wid };
    });
  }

  setProfile(sessionId: string, input: ProfileSetInput): Promise<void> {
    return this.runVoid(sessionId, async (c) => {
      if (input.name) await c.setProfileName(input.name);
      if (input.status) await c.setProfileStatus(input.status);
      if (input.pictureBytes) {
        const dataUrl = `data:image/jpeg;base64,${input.pictureBytes.toString('base64')}`;
        await (c as unknown as { setProfilePic: (b64: string) => Promise<void> }).setProfilePic(dataUrl);
      }
    });
  }

  // ─── Labels ──────────────────────────────────────────────────────────────

  listLabels(sessionId: string): Promise<Array<{ id: string; name: string; color?: number }>> {
    return this.runSend(sessionId, async (c) => {
      const labels = await (c as unknown as {
        getAllLabels: () => Promise<Array<{ id: string; name: string; hexColor?: string; color?: number }>>;
      }).getAllLabels();
      return labels.map((l) => ({ id: l.id, name: l.name, color: l.color }));
    });
  }

  async createLabel(sessionId: string, name: string, _color?: number): Promise<{ id: string }> {
    return this.runSend(sessionId, async (c) => {
      const res = await (c as unknown as {
        addNewLabel: (name: string) => Promise<{ id: string } | string>;
      }).addNewLabel(name);
      const id = typeof res === 'string' ? res : res.id;
      return { id };
    });
  }

  deleteLabel(sessionId: string, labelId: string): Promise<void> {
    return this.runVoid(sessionId, async (c) => {
      await (c as unknown as { deleteLabel: (id: string) => Promise<void> }).deleteLabel(labelId);
    });
  }

  assignLabel(sessionId: string, input: LabelAssignInput): Promise<void> {
    return this.runVoid(sessionId, async (c) => {
      await (c as unknown as {
        addOrRemoveLabels: (jids: string[], spec: Array<{ labelId: string; type: 'add' | 'remove' }>) => Promise<void>;
      }).addOrRemoveLabels([input.chatJid], [{ labelId: input.labelId, type: input.add ? 'add' : 'remove' }]);
    });
  }

  // ─── Status / Stories ────────────────────────────────────────────────────

  postStatus(sessionId: string, input: StatusPostInput): Promise<{ waId: string }> {
    return this.runSend(sessionId, async (c) => {
      if (input.type === 'text') {
        const r = await (c as unknown as {
          sendTextStatus: (body: string) => Promise<{ id: string }>;
        }).sendTextStatus(input.body ?? '');
        return { waId: r.id };
      }
      if (!input.bytes || !input.mimetype) {
        throw AppError.validation('media bytes + mimetype required for image/video status');
      }
      const dataUrl = `data:${input.mimetype};base64,${input.bytes.toString('base64')}`;
      const r = await (c as unknown as {
        sendImageStatus: (b64: string, opts?: { caption?: string }) => Promise<{ id: string }>;
        sendVideoStatus: (b64: string, opts?: { caption?: string }) => Promise<{ id: string }>;
      })[input.type === 'image' ? 'sendImageStatus' : 'sendVideoStatus'](dataUrl, {
        caption: input.caption,
      });
      return { waId: r.id };
    });
  }

  // ─── Catalog ─────────────────────────────────────────────────────────────

  async listProducts(sessionId: string): Promise<Array<Record<string, unknown>>> {
    return this.runSend(sessionId, async (c) => {
      const wid = await c.getWid();
      const products = await (c as unknown as {
        getProducts: (jid: string) => Promise<Array<Record<string, unknown>>>;
      }).getProducts(wid);
      return products ?? [];
    }).catch(() => []);
  }

  async listOrders(_sessionId: string): Promise<Array<Record<string, unknown>>> {
    // wppconnect surfaces order via events; bulk listing not in lib. Return empty.
    return [];
  }

  // ─── Inbound media ───────────────────────────────────────────────────────

  async downloadMedia(
    sessionId: string,
    waId: string,
  ): Promise<{ bytes: Buffer; mimetype: string }> {
    return this.runSend(sessionId, async (c) => {
      const m = await c.getMessageById(waId);
      if (!m) throw AppError.notFound('message not found');
      const buf = (await c.decryptFile(m as never)) as Buffer | { toString: () => string };
      const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf), 'base64');
      const mimetype = (m as unknown as { mimetype?: string }).mimetype ?? 'application/octet-stream';
      return { bytes, mimetype };
    });
  }

  // ─── Internals ───────────────────────────────────────────────────────────

  private runSend<T>(sessionId: string, fn: (client: Whatsapp) => Promise<T>): Promise<T> {
    const r = this.sessions.get(sessionId);
    if (!r) throw AppError.sessionNotFound(sessionId);
    if (r.status !== 'CONNECTED') throw AppError.sessionNotConnected(sessionId);
    return this.throttle.run(sessionId, () => withRetry(() => fn(r.client), 3));
  }

  private async runVoid(sessionId: string, fn: (client: Whatsapp) => Promise<void>): Promise<void> {
    await this.runSend(sessionId, fn);
  }

  private subscribe(sessionId: string, client: Whatsapp): void {
    client.onMessage((msg) => {
      this.sessions.touch(sessionId);
      this.emitter.emit('message.received', sessionId, { msg, mapper: mapInboundMessage });
    });

    client.onAck((ack) => {
      const waId = (ack as unknown as { id?: { _serialized?: string } }).id?._serialized
        ?? (ack as unknown as { id?: string }).id
        ?? '';
      const ackVal = (ack as unknown as { ack?: number }).ack ?? 0;
      this.emitter.emit('message.ack', sessionId, {
        waId: String(waId),
        ack: ackVal,
        timestamp: new Date(),
      });
    });

    (client as unknown as {
      onIncomingCall: (fn: (call: unknown) => void) => void;
    }).onIncomingCall((call) => {
      const c = call as { id?: string; peerJid?: string; isVideo?: boolean };
      this.emitter.emit('call.incoming', sessionId, {
        callId: c.id ?? '',
        fromJid: c.peerJid ?? '',
        isVideo: !!c.isVideo,
      });
    });

    (client as unknown as {
      onParticipantsChanged: (fn: (e: unknown) => void) => void;
    }).onParticipantsChanged((e) => {
      const ev = e as { groupId?: string; action?: string; who?: string[] };
      const action = (ev.action ?? 'add') as 'add' | 'remove' | 'promote' | 'demote';
      this.emitter.emit('group.participants_changed', sessionId, {
        groupJid: ev.groupId ?? '',
        action,
        participants: ev.who ?? [],
      });
    });

    (client as unknown as {
      onStateChange: (fn: (s: string) => void) => void;
    }).onStateChange((s) => {
      const mapped = mapStreamState(s);
      if (mapped) {
        this.sessions.setStatus(sessionId, mapped);
        this.emitter.emit('session.status', sessionId, { status: mapped });
      }
    });
  }
}

function mapStatus(s: string): SessionStatus | null {
  switch (s) {
    case 'isLogged':
    case 'qrReadSuccess':
    case 'inChat':
    case 'chatsAvailable':
      return 'CONNECTED';
    case 'notLogged':
    case 'qrReadFail':
      return 'PAIRING';
    case 'autocloseCalled':
    case 'desconnectedMobile':
    case 'deleteToken':
      return 'DISCONNECTED';
    case 'serverClose':
      return 'OPENING';
    case 'browserClose':
      return 'DISCONNECTED';
    default:
      return null;
  }
}

function mapStreamState(s: string): SessionStatus | null {
  switch (s) {
    case 'CONNECTED':
      return 'CONNECTED';
    case 'OPENING':
    case 'PAIRING':
      return 'OPENING';
    case 'CONFLICT':
      return 'CONFLICT';
    case 'UNPAIRED':
    case 'UNPAIRED_IDLE':
      return 'DISCONNECTED';
    default:
      return null;
  }
}

function mediaTypeToMsgType(t: string): 'IMAGE' | 'VIDEO' | 'AUDIO' | 'PTT' | 'DOCUMENT' | 'STICKER' {
  switch (t) {
    case 'image':
      return 'IMAGE';
    case 'video':
      return 'VIDEO';
    case 'audio':
      return 'AUDIO';
    case 'ptt':
      return 'PTT';
    case 'sticker':
      return 'STICKER';
    case 'document':
    default:
      return 'DOCUMENT';
  }
}

function toSendResult(r: unknown, type: SendResult['type']): SendResult {
  const res = r as { id?: string | { _serialized?: string }; ack?: number; t?: number };
  const waId =
    typeof res.id === 'string' ? res.id : res.id?._serialized ?? '';
  return {
    waId,
    ack: typeof res.ack === 'number' ? res.ack : 0,
    timestamp: new Date(((res.t ?? Date.now() / 1000) as number) * 1000),
    type,
  };
}

async function withRetry<T>(fn: () => Promise<T>, attempts: number): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (!RETRYABLE.test(msg)) break;
      await new Promise((r) => setTimeout(r, [500, 2000, 5000][i] ?? 5000));
    }
  }
  if (lastErr instanceof AppError) throw lastErr;
  throw AppError.wppInternal(
    lastErr instanceof Error ? lastErr.message : String(lastErr),
    lastErr,
  );
}

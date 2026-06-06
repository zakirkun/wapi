import { AppError } from '../core/errors.js';
import type {
  IMessageRepo,
  ISessionRepo,
  IWebhookQueue,
  IWppGateway,
  MessageRow,
  SendButtonsInput,
  SendContactInput,
  SendListInput,
  SendLocationInput,
  SendMediaInput,
  SendPollInput,
  SendReactionInput,
  SendTextInput,
} from '../core/ports/index.js';
import type { IRateLimiter } from '../core/ports/rate-limiter.js';
import type { GuardService } from './guard.service.js';
import type { MimicryService } from './mimicry.service.js';
import type { WarmupService } from './warmup.service.js';

export interface SendOptions {
  idemKey?: string | null;
  /** When true, skip queue+delay on cap and reject instead (default false → queue). */
  failFastOnCap?: boolean;
}

export interface MessagingDeps {
  rateLimiter?: IRateLimiter;
  warmup?: WarmupService;
  mimicry?: MimicryService;
  guard?: GuardService;
  sessionRepo?: ISessionRepo;
  webhooks?: IWebhookQueue;
}

export class MessagingService {
  private readonly antiban: MessagingDeps;

  constructor(
    private readonly gateway: IWppGateway,
    private readonly repo: IMessageRepo,
    antiban: MessagingDeps = {},
  ) {
    this.antiban = antiban;
  }

  async sendText(sessionId: string, input: SendTextInput, opts: SendOptions = {}): Promise<MessageRow> {
    return this.send(sessionId, { ...opts, idemKey: opts.idemKey ?? null, toJid: input.to }, async () => {
      const row = await this.repo.create({
        sessionId,
        chatId: input.to,
        toJid: input.to,
        direction: 'OUT',
        type: 'TEXT',
        body: input.body,
        timestamp: new Date(),
        idemKey: opts.idemKey ?? null,
      });
      return { row, send: () => this.gateway.sendText(sessionId, input) };
    });
  }

  async sendMedia(
    sessionId: string,
    input: SendMediaInput,
    opts: SendOptions = {},
  ): Promise<MessageRow> {
    return this.send(sessionId, { idemKey: opts.idemKey ?? null, toJid: input.to }, async () => {
      const row = await this.repo.create({
        sessionId,
        chatId: input.to,
        toJid: input.to,
        direction: 'OUT',
        type: mediaTypeToMsgType(input.type),
        caption: input.caption ?? null,
        mediaMime: input.mimetype,
        mediaSize: input.bytes.length,
        timestamp: new Date(),
        idemKey: opts.idemKey ?? null,
      });
      return { row, send: () => this.gateway.sendMedia(sessionId, input) };
    });
  }

  async sendLocation(
    sessionId: string,
    input: SendLocationInput,
    opts: SendOptions = {},
  ): Promise<MessageRow> {
    return this.send(sessionId, { idemKey: opts.idemKey ?? null, toJid: input.to }, async () => {
      const row = await this.repo.create({
        sessionId,
        chatId: input.to,
        toJid: input.to,
        direction: 'OUT',
        type: 'LOCATION',
        body: `${input.lat},${input.lng}`,
        timestamp: new Date(),
        idemKey: opts.idemKey ?? null,
      });
      return { row, send: () => this.gateway.sendLocation(sessionId, input) };
    });
  }

  async sendContact(
    sessionId: string,
    input: SendContactInput,
    opts: SendOptions = {},
  ): Promise<MessageRow> {
    return this.send(sessionId, { idemKey: opts.idemKey ?? null, toJid: input.to }, async () => {
      const row = await this.repo.create({
        sessionId,
        chatId: input.to,
        toJid: input.to,
        direction: 'OUT',
        type: 'CONTACT',
        timestamp: new Date(),
        idemKey: opts.idemKey ?? null,
      });
      return { row, send: () => this.gateway.sendContact(sessionId, input) };
    });
  }

  async sendList(
    sessionId: string,
    input: SendListInput,
    opts: SendOptions = {},
  ): Promise<MessageRow> {
    return this.send(sessionId, { idemKey: opts.idemKey ?? null, toJid: input.to }, async () => {
      const row = await this.repo.create({
        sessionId,
        chatId: input.to,
        toJid: input.to,
        direction: 'OUT',
        type: 'LIST',
        body: input.description,
        timestamp: new Date(),
        idemKey: opts.idemKey ?? null,
      });
      return { row, send: () => this.gateway.sendList(sessionId, input) };
    });
  }

  async sendButtons(
    sessionId: string,
    input: SendButtonsInput,
    opts: SendOptions = {},
  ): Promise<MessageRow> {
    return this.send(sessionId, { idemKey: opts.idemKey ?? null, toJid: input.to }, async () => {
      const row = await this.repo.create({
        sessionId,
        chatId: input.to,
        toJid: input.to,
        direction: 'OUT',
        type: 'BUTTONS',
        body: input.body,
        timestamp: new Date(),
        idemKey: opts.idemKey ?? null,
      });
      return { row, send: () => this.gateway.sendButtons(sessionId, input) };
    });
  }

  async sendPoll(
    sessionId: string,
    input: SendPollInput,
    opts: SendOptions = {},
  ): Promise<MessageRow> {
    return this.send(sessionId, { idemKey: opts.idemKey ?? null, toJid: input.to }, async () => {
      const row = await this.repo.create({
        sessionId,
        chatId: input.to,
        toJid: input.to,
        direction: 'OUT',
        type: 'POLL',
        body: input.name,
        timestamp: new Date(),
        idemKey: opts.idemKey ?? null,
      });
      return { row, send: () => this.gateway.sendPoll(sessionId, input) };
    });
  }

  async sendReaction(sessionId: string, input: SendReactionInput): Promise<void> {
    await this.gateway.sendReaction(sessionId, input);
  }

  async edit(sessionId: string, waId: string, body: string): Promise<void> {
    await this.gateway.editMessage(sessionId, waId, body);
  }

  async delete(sessionId: string, waId: string, forEveryone = true): Promise<void> {
    await this.gateway.deleteMessage(sessionId, waId, forEveryone);
  }

  async markRead(sessionId: string, chatJid: string): Promise<void> {
    await this.gateway.markRead(sessionId, chatJid);
  }

  list(input: { sessionId: string; chatId?: string; before?: Date; limit: number }): Promise<MessageRow[]> {
    return this.repo.list(input);
  }

  private async send(
    sessionId: string,
    opts: { idemKey: string | null; failFastOnCap?: boolean; toJid?: string | null },
    plan: () => Promise<{ row: MessageRow; send: () => Promise<{ waId: string; ack: number }> }>,
  ): Promise<MessageRow> {
    if (opts.idemKey) {
      const prior = await this.repo.findByIdemKey(sessionId, opts.idemKey);
      if (prior) return prior;
    }

    // Anti-ban: pause guard
    if (this.antiban.guard) {
      const pause = await this.antiban.guard.getPauseStatus(sessionId);
      if (pause.pausedUntil) {
        throw new AppError({
          code: 'SESSION_PAUSED',
          status: 423,
          message: `session paused until ${pause.pausedUntil.toISOString()} (${pause.reason ?? 'unknown'})`,
          details: { pausedUntil: pause.pausedUntil, reason: pause.reason },
        });
      }
    }

    // Anti-ban: rate limiter + warmup
    if (this.antiban.rateLimiter && this.antiban.sessionRepo && opts.toJid) {
      const session = await this.antiban.sessionRepo.findById(sessionId);
      if (!session) throw AppError.sessionNotFound(sessionId);
      const warmup = this.antiban.warmup
        ? this.antiban.warmup.computeCap({
            enabled: session.warmupEnabled,
            startedAt: session.warmupStartedAt,
            configuredDailyCap: session.dailyCap,
            override: session.warmupOverride,
            now: new Date(),
          })
        : { dailyCap: session.dailyCap, day: 0, active: false };
      const caps = {
        minuteCap: session.minuteCap,
        hourlyCap: session.hourlyCap,
        dailyCap: warmup.dailyCap,
        recipientCooldownSec: session.recipientCooldownSec,
      };
      // Up to 2 acquire attempts: first try → on cap, queue with delay → retry.
      let attempt = 0;
      while (attempt < 2) {
        const r = await this.antiban.rateLimiter.acquire({ sessionId, toJid: opts.toJid, caps });
        if (r.allowed) break;
        if (opts.failFastOnCap) {
          throw new AppError({
            code: 'RATE_LIMITED',
            status: 429,
            message: `rate limit (${r.bucket}) — wait ${r.waitMs}ms`,
            details: { bucket: r.bucket, waitMs: r.waitMs, usage: r.usage },
          });
        }
        // Queue + delay
        await this.antiban.webhooks
          ?.enqueue({
            sessionId,
            event: 'session.rate_limited',
            payload: { bucket: r.bucket, waitMs: r.waitMs, usage: r.usage },
          })
          .catch(() => undefined);
        await new Promise((res) => setTimeout(res, Math.min(r.waitMs, 5_000)));
        attempt++;
      }
    }

    const { row, send } = await plan();

    // Mimicry pre-send: typing presence (text only — short bursts only).
    if (this.antiban.mimicry && opts.toJid && row.type === 'TEXT') {
      const session = await this.antiban.sessionRepo?.findById(sessionId);
      if (session?.mimicryEnabled) {
        await this.antiban.mimicry
          .typingPresence(
            this.gateway,
            sessionId,
            opts.toJid,
            { enabled: session.mimicryEnabled, jitterPct: session.jitterPct },
            'composing',
          )
          .catch(() => undefined);
      }
    }

    try {
      const result = await send();
      await this.repo.setSent(row.id, result.waId, result.ack);
      this.antiban.guard?.reportSuccess(sessionId).catch(() => undefined);
      this.antiban.guard?.reportOutbound(sessionId).catch(() => undefined);
      return { ...row, waId: result.waId, status: 'SENT' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code = err instanceof AppError ? err.code : 'WPP_INTERNAL';
      await this.repo.setFailed(row.id, code, msg).catch(() => undefined);
      this.antiban.guard?.reportFailure(sessionId, code).catch(() => undefined);
      throw err;
    }
  }
}

function mediaTypeToMsgType(t: SendMediaInput['type']): MessageRow['type'] {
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

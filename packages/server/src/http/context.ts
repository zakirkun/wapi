import type { Context } from 'hono';
import type { SessionContext } from '../core/domain/index.js';
import type { SessionService } from '../services/session.service.js';
import type { MessagingService } from '../services/messaging.service.js';
import type { ChatService } from '../services/chat.service.js';
import type { GroupService } from '../services/group.service.js';
import type { ProfileService } from '../services/profile.service.js';
import type { LabelService } from '../services/label.service.js';
import type { StatusService } from '../services/status.service.js';
import type { CatalogService } from '../services/catalog.service.js';
import type { WebhookService } from '../services/webhook.service.js';
import type { MediaService } from '../services/media.service.js';
import type { CampaignService } from '../services/campaign.service.js';
import type { TemplateService } from '../services/template.service.js';
import type { OptOutService } from '../services/optout.service.js';
import type { GuardService } from '../services/guard.service.js';
import type { WarmupService } from '../services/warmup.service.js';
import type { IRateLimiter } from '../core/ports/rate-limiter.js';
import type {
  IMediaJobRepo,
  IMessageEditRepo,
  IPollVoteRepo,
} from '../core/ports/v2-repos.js';

export interface AppServices {
  session: SessionService;
  messaging: MessagingService;
  chat: ChatService;
  group: GroupService;
  profile: ProfileService;
  label: LabelService;
  status: StatusService;
  catalog: CatalogService;
  webhook: WebhookService;
  media: MediaService;
  campaign: CampaignService;
  template: TemplateService;
  optout: OptOutService;
  pollVote: IPollVoteRepo;
  mediaJob: IMediaJobRepo;
  messageEdit: IMessageEditRepo;
  guard: GuardService;
  warmup: WarmupService;
  rateLimiter: IRateLimiter;
}

export function getServices(c: Context): AppServices {
  const s = c.get('services' as never) as AppServices | undefined;
  if (!s) throw new Error('services not bound on context');
  return s;
}

export function getSessionCtx(c: Context): SessionContext {
  return c.get('sessionCtx');
}

export function resolveSessionId(c: Context, paramId?: string): string {
  const ctx = getSessionCtx(c);
  if (ctx.isMaster) {
    if (!paramId) throw new Error('master must specify session id');
    return paramId;
  }
  return ctx.sessionId;
}

import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { getPrisma } from './infra/db/prisma.js';
import { PrismaSessionRepo } from './infra/repos/session.repo.js';
import { PrismaSessionTokenRepo } from './infra/repos/session-token.repo.js';
import { PrismaMessageRepo } from './infra/repos/message.repo.js';
import { PrismaChatRepo } from './infra/repos/chat.repo.js';
import { PrismaContactRepo } from './infra/repos/contact.repo.js';
import { PrismaGroupRepo } from './infra/repos/group.repo.js';
import { PrismaLabelRepo } from './infra/repos/label.repo.js';
import { PrismaWebhookRepo } from './infra/repos/webhook.repo.js';
import { PrismaWebhookDeliveryRepo } from './infra/repos/webhook-delivery.repo.js';
import { PrismaProductRepo } from './infra/repos/product.repo.js';
import { PrismaOrderRepo } from './infra/repos/order.repo.js';
import { PrismaTemplateRepo } from './infra/repos/template.repo.js';
import { PrismaCampaignRepo } from './infra/repos/campaign.repo.js';
import { PrismaCampaignTargetRepo } from './infra/repos/campaign-target.repo.js';
import { PrismaOptOutRepo } from './infra/repos/optout.repo.js';
import { PrismaOptOutKeywordRepo } from './infra/repos/optout-keyword.repo.js';
import { PrismaNewsletterRepo } from './infra/repos/newsletter.repo.js';
import { PrismaCommunityRepo } from './infra/repos/community.repo.js';
import { PrismaMediaJobRepo } from './infra/repos/media-job.repo.js';
import { PrismaMessageEditRepo } from './infra/repos/message-edit.repo.js';
import { PrismaPollVoteRepo } from './infra/repos/poll-vote.repo.js';
import { FsMediaStore } from './infra/media/fs-media-store.js';
import { NodeEventBus } from './infra/eventbus/event-bus.js';
import { BullWebhookQueue } from './infra/webhook/bull-queue.js';
import { BullCampaignDispatcher } from './infra/queue/campaign-dispatcher.js';
import { BullMediaPipelineQueue } from './infra/queue/media-queue.js';
import { WppConnectGateway } from './infra/wpp/gateway.js';
import { WsServer } from './infra/ws/ws-server.js';
import { SessionService } from './services/session.service.js';
import { MessagingService } from './services/messaging.service.js';
import { ChatService } from './services/chat.service.js';
import { GroupService } from './services/group.service.js';
import { ProfileService } from './services/profile.service.js';
import { LabelService } from './services/label.service.js';
import { StatusService } from './services/status.service.js';
import { CatalogService } from './services/catalog.service.js';
import { WebhookService } from './services/webhook.service.js';
import { MediaService } from './services/media.service.js';
import { CampaignService } from './services/campaign.service.js';
import { TemplateService } from './services/template.service.js';
import { OptOutService } from './services/optout.service.js';
import { MediaPipelineService } from './services/media-pipeline.service.js';
import { InboundEventService } from './services/inbound-event.service.js';
import { GuardService } from './services/guard.service.js';
import { WarmupService } from './services/warmup.service.js';
import { MimicryService } from './services/mimicry.service.js';
import { RedisRateLimiter } from './infra/antiban/redis-rate-limiter.js';
import type { AppServices } from './http/context.js';
import type { Env } from './env.js';

export interface Container {
  services: AppServices;
  sessionRepo: PrismaSessionRepo;
  gateway: WppConnectGateway;
  webhookQueue: BullWebhookQueue;
  campaignDispatcher: BullCampaignDispatcher;
  mediaPipeline: BullMediaPipelineQueue;
  wsServer: WsServer;
  inbound: InboundEventService;
  antibanRedis: Redis;
  guard: GuardService;
  ioRatioInterval: NodeJS.Timeout | null;
}

export function buildContainer(env: Env, logger: Logger): Container {
  const prisma = getPrisma();

  // Repos
  const sessionRepo = new PrismaSessionRepo(prisma);
  const sessionTokenRepo = new PrismaSessionTokenRepo(prisma);
  const messageRepo = new PrismaMessageRepo(prisma);
  const chatRepo = new PrismaChatRepo(prisma);
  const contactRepo = new PrismaContactRepo(prisma);
  const groupRepo = new PrismaGroupRepo(prisma);
  const labelRepo = new PrismaLabelRepo(prisma);
  const webhookRepo = new PrismaWebhookRepo(prisma);
  const deliveryRepo = new PrismaWebhookDeliveryRepo(prisma);
  const productRepo = new PrismaProductRepo(prisma);
  const orderRepo = new PrismaOrderRepo(prisma);
  const templateRepo = new PrismaTemplateRepo(prisma);
  const campaignRepo = new PrismaCampaignRepo(prisma);
  const campaignTargetRepo = new PrismaCampaignTargetRepo(prisma);
  const optoutRepo = new PrismaOptOutRepo(prisma);
  const optoutKeywordRepo = new PrismaOptOutKeywordRepo(prisma);
  const newsletterRepo = new PrismaNewsletterRepo(prisma);
  const communityRepo = new PrismaCommunityRepo(prisma);
  const mediaJobRepo = new PrismaMediaJobRepo(prisma);
  const messageEditRepo = new PrismaMessageEditRepo(prisma);
  const pollVoteRepo = new PrismaPollVoteRepo(prisma);

  // Infra
  const mediaStore = new FsMediaStore(env);
  const eventBus = new NodeEventBus();
  const wsServer = new WsServer(eventBus, logger);
  wsServer.start();

  const webhookQueue = new BullWebhookQueue({
    redisUrl: env.REDIS_URL,
    webhookRepo,
    deliveryRepo,
    timeoutMs: env.WEBHOOK_TIMEOUT_MS,
    maxAttempts: env.WEBHOOK_MAX_ATTEMPTS,
    logger,
  });
  const gateway = new WppConnectGateway({
    tokenRepo: sessionTokenRepo,
    logger,
    chromiumPath: env.CHROMIUM_PATH,
    chromiumProfilesDir: env.CHROMIUM_PROFILES_DIR,
    headless: env.CHROMIUM_HEADLESS,
    defaultThrottleMs: env.THROTTLE_MS_DEFAULT,
  });

  // Media pipeline (worker runs only if WORKER_ROLE includes media)
  const mediaPipeline = new BullMediaPipelineQueue({
    redisUrl: env.REDIS_URL,
    logger,
    jobRepo: mediaJobRepo,
    mediaStore,
    webhooks: webhookQueue,
    ffmpegPath: env.FFMPEG_PATH,
    thumbnailUpdater: async (_sessionId, messageId, thumbUrl) => {
      await prisma.message.update({ where: { id: messageId }, data: { thumbnailUrl: thumbUrl } });
    },
    pipelineMaxBytes: env.MEDIA_PIPELINE_MAX_BYTES,
    jobTimeoutMs: env.MEDIA_JOB_TIMEOUT_MS,
    workerConcurrency: env.MEDIA_WORKER_CONCURRENCY,
    runWorker: env.WORKER_ROLE === 'media' || env.WORKER_ROLE === 'all',
  });

  const mediaPipelineService = new MediaPipelineService(mediaPipeline, logger, {
    enabled: env.MEDIA_PIPELINE_ENABLED,
  });

  const templateService = new TemplateService(templateRepo);
  const optoutService = new OptOutService(optoutRepo, optoutKeywordRepo, webhookQueue);

  // Anti-ban: dedicated Redis conn for rate limiter + guard counters.
  const antibanRedis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
  const rateLimiter = new RedisRateLimiter(antibanRedis);
  const warmup = new WarmupService();
  const mimicry = new MimicryService();
  const guard = new GuardService({
    redis: antibanRedis,
    sessionRepo,
    webhooks: webhookQueue,
    eventBus,
    logger,
  });

  // Campaign dispatcher needs messaging + optout + templates first.
  const messagingService = new MessagingService(gateway, messageRepo, {
    rateLimiter,
    warmup,
    mimicry,
    guard,
    sessionRepo,
    webhooks: webhookQueue,
  });

  // Late-bound holder so dispatcher can call campaignService.refreshTotals after wiring.
  const lateBindings: { campaignService?: CampaignService } = {};

  const campaignDispatcher: BullCampaignDispatcher = new BullCampaignDispatcher({
    redisUrl: env.REDIS_URL,
    logger,
    campaignRepo,
    targetRepo: campaignTargetRepo,
    templates: templateService,
    messaging: messagingService,
    optout: optoutService,
    webhooks: webhookQueue,
    refreshTotals: async (id: string): Promise<Record<string, number>> => {
      if (!lateBindings.campaignService) return {};
      return lateBindings.campaignService.refreshTotals(id);
    },
  });

  const campaignService: CampaignService = new CampaignService(
    campaignRepo,
    campaignTargetRepo,
    templateService,
    campaignDispatcher,
    webhookQueue,
  );
  lateBindings.campaignService = campaignService;

  // Services container
  const services: AppServices = {
    session: new SessionService(sessionRepo, gateway, eventBus),
    messaging: messagingService,
    chat: new ChatService(chatRepo, gateway),
    group: new GroupService(groupRepo, gateway),
    profile: new ProfileService(gateway),
    label: new LabelService(labelRepo, gateway),
    status: new StatusService(gateway),
    catalog: new CatalogService(productRepo, orderRepo, gateway),
    webhook: new WebhookService(webhookRepo, deliveryRepo),
    media: new MediaService(mediaStore),
    campaign: campaignService,
    template: templateService,
    optout: optoutService,
    pollVote: pollVoteRepo,
    mediaJob: mediaJobRepo,
    messageEdit: messageEditRepo,
    guard,
    warmup,
    rateLimiter,
  };

  const inbound = new InboundEventService(
    gateway,
    messageRepo,
    chatRepo,
    contactRepo,
    mediaStore,
    webhookQueue,
    eventBus,
    logger,
    {
      mediaPipeline: mediaPipelineService,
      optout: optoutService,
      messageEdit: messageEditRepo,
      pollVote: pollVoteRepo,
      newsletter: newsletterRepo,
      community: communityRepo,
      guard,
    },
  );

  // Periodic I/O ratio check across all CONNECTED sessions.
  const ioRatioInterval = setInterval(() => {
    sessionRepo
      .findRevivable()
      .then(async (rows) => {
        for (const r of rows) {
          await guard.checkIoRatio(r.id).catch(() => undefined);
        }
      })
      .catch(() => undefined);
  }, 60_000);
  ioRatioInterval.unref?.();

  return {
    services,
    sessionRepo,
    gateway,
    webhookQueue,
    campaignDispatcher,
    mediaPipeline,
    wsServer,
    inbound,
    antibanRedis,
    guard,
    ioRatioInterval,
  };
}

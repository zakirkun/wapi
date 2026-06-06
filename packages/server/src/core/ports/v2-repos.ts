import type { MsgType } from '../domain/index.js';

export interface TemplateRow {
  id: string;
  sessionId: string;
  name: string;
  type: MsgType;
  body: string | null;
  caption: string | null;
  mediaRef: string | null;
  mediaMime: string | null;
  variables: string[];
  meta: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

export type CampaignStatus =
  | 'DRAFT'
  | 'SCHEDULED'
  | 'RUNNING'
  | 'PAUSED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'FAILED';

export type CampaignTargetStatus = 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED' | 'OPTED_OUT';

export interface CampaignRow {
  id: string;
  sessionId: string;
  name: string;
  templateId: string | null;
  inlineBody: string | null;
  inlineType: MsgType | null;
  status: CampaignStatus;
  scheduledAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  totals: Record<string, number> | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CampaignTargetRow {
  id: string;
  campaignId: string;
  toJid: string;
  vars: Record<string, unknown> | null;
  status: CampaignTargetStatus;
  attempts: number;
  messageId: string | null;
  errorCode: string | null;
  errorMsg: string | null;
  sentAt: Date | null;
}

export interface ITemplateRepo {
  create(input: Omit<TemplateRow, 'id' | 'createdAt' | 'updatedAt'>): Promise<TemplateRow>;
  findById(id: string): Promise<TemplateRow | null>;
  findByName(sessionId: string, name: string): Promise<TemplateRow | null>;
  list(sessionId: string): Promise<TemplateRow[]>;
  update(id: string, patch: Partial<Omit<TemplateRow, 'id' | 'sessionId' | 'createdAt'>>): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface ICampaignRepo {
  create(input: {
    sessionId: string;
    name: string;
    templateId?: string | null;
    inlineBody?: string | null;
    inlineType?: MsgType | null;
    scheduledAt?: Date | null;
    createdBy?: string | null;
  }): Promise<CampaignRow>;
  findById(id: string): Promise<CampaignRow | null>;
  list(sessionId: string, status?: CampaignStatus): Promise<CampaignRow[]>;
  update(id: string, patch: Partial<CampaignRow>): Promise<void>;
  setStatus(id: string, status: CampaignStatus, extra?: Partial<CampaignRow>): Promise<void>;
  computeTotals(id: string): Promise<Record<string, number>>;
}

export interface ICampaignTargetRepo {
  bulkCreate(
    campaignId: string,
    items: Array<{ toJid: string; vars?: Record<string, unknown> }>,
  ): Promise<CampaignTargetRow[]>;
  list(
    campaignId: string,
    opts?: { status?: CampaignTargetStatus; limit?: number; offset?: number },
  ): Promise<CampaignTargetRow[]>;
  findById(id: string): Promise<CampaignTargetRow | null>;
  setSent(id: string, messageId: string): Promise<void>;
  setFailed(id: string, code: string, msg: string, attempts: number): Promise<void>;
  setSkipped(id: string, reason: 'OPTED_OUT' | 'SKIPPED'): Promise<void>;
  delete(id: string): Promise<void>;
  countByStatus(campaignId: string): Promise<Record<string, number>>;
  pendingForCampaign(campaignId: string): Promise<CampaignTargetRow[]>;
}

export interface OptOutRow {
  sessionId: string;
  jid: string;
  reason: string | null;
  source: string;
  createdAt: Date;
}

export interface IOptOutRepo {
  list(sessionId: string): Promise<OptOutRow[]>;
  isOptedOut(sessionId: string, jid: string): Promise<boolean>;
  add(sessionId: string, jid: string, reason: string | null, source: string): Promise<OptOutRow>;
  remove(sessionId: string, jid: string): Promise<void>;
}

export interface IOptOutKeywordRepo {
  list(sessionId: string): Promise<Array<{ keyword: string; enabled: boolean }>>;
  set(sessionId: string, keywords: Array<{ keyword: string; enabled: boolean }>): Promise<void>;
  match(sessionId: string, body: string): Promise<string | null>;
}

export interface NewsletterRow {
  sessionId: string;
  jid: string;
  name: string | null;
  description: string | null;
  pictureUrl: string | null;
  inviteCode: string | null;
  isOwner: boolean;
  followersCount: number | null;
  meta: Record<string, unknown> | null;
  updatedAt: Date;
}

export interface INewsletterRepo {
  upsert(input: Partial<NewsletterRow> & { sessionId: string; jid: string }): Promise<void>;
  list(sessionId: string): Promise<NewsletterRow[]>;
  get(sessionId: string, jid: string): Promise<NewsletterRow | null>;
  delete(sessionId: string, jid: string): Promise<void>;
}

export interface CommunityRow {
  sessionId: string;
  jid: string;
  subject: string | null;
  description: string | null;
  ownerJid: string | null;
  linkedGroups: string[] | null;
  meta: Record<string, unknown> | null;
  updatedAt: Date;
}

export interface ICommunityRepo {
  upsert(input: Partial<CommunityRow> & { sessionId: string; jid: string }): Promise<void>;
  list(sessionId: string): Promise<CommunityRow[]>;
  get(sessionId: string, jid: string): Promise<CommunityRow | null>;
}

export interface MessageEditRow {
  id: string;
  sessionId: string;
  waId: string;
  prevBody: string | null;
  newBody: string;
  editedAt: Date;
  createdAt: Date;
}

export interface IMessageEditRepo {
  append(input: Omit<MessageEditRow, 'id' | 'createdAt'>): Promise<MessageEditRow>;
  list(sessionId: string, waId: string): Promise<MessageEditRow[]>;
}

export interface PollVoteRow {
  id: string;
  sessionId: string;
  pollWaId: string;
  voterJid: string;
  selectedIds: string[];
  votedAt: Date;
  createdAt: Date;
}

export interface IPollVoteRepo {
  upsert(input: Omit<PollVoteRow, 'id' | 'createdAt'>): Promise<void>;
  list(sessionId: string, pollWaId: string): Promise<PollVoteRow[]>;
  tally(sessionId: string, pollWaId: string): Promise<Record<string, number>>;
}

export type MediaJobStatus = 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED';
export type MediaJobKind =
  | 'TRANSCODE_AUDIO'
  | 'TRANSCODE_VIDEO'
  | 'TRANSCODE_IMAGE'
  | 'THUMBNAIL';

export interface MediaJobRow {
  id: string;
  sessionId: string;
  sourceRef: string;
  kind: MediaJobKind;
  status: MediaJobStatus;
  outputRef: string | null;
  errorMsg: string | null;
  durationMs: number | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
}

export interface IMediaJobRepo {
  create(input: { sessionId: string; sourceRef: string; kind: MediaJobKind }): Promise<MediaJobRow>;
  findById(id: string): Promise<MediaJobRow | null>;
  setRunning(id: string): Promise<void>;
  setDone(id: string, outputRef: string | null, durationMs: number): Promise<void>;
  setFailed(id: string, errorMsg: string): Promise<void>;
  listForSource(sourceRef: string): Promise<MediaJobRow[]>;
}

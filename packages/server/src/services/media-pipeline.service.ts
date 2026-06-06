import type { Logger } from 'pino';
import type { IMediaPipelineQueue } from '../core/ports/media-pipeline-queue.js';
import type { MediaJobKind } from '../core/ports/v2-repos.js';

export interface PipelineRules {
  /** When false: skip enqueueing entirely. */
  enabled: boolean;
}

const KIND_BY_MIME: Array<{ test: RegExp; kinds: MediaJobKind[] }> = [
  { test: /^image\//i, kinds: ['THUMBNAIL'] },
  { test: /^video\//i, kinds: ['THUMBNAIL', 'TRANSCODE_VIDEO'] },
  { test: /^audio\//i, kinds: ['TRANSCODE_AUDIO'] },
];

export class MediaPipelineService {
  constructor(
    private readonly queue: IMediaPipelineQueue,
    private readonly logger: Logger,
    private readonly rules: PipelineRules,
  ) {}

  async onInbound(input: {
    sessionId: string;
    sourceRef: string;
    mimetype: string;
    messageId: string | null;
  }): Promise<void> {
    if (!this.rules.enabled) return;
    const matched = KIND_BY_MIME.find((r) => r.test.test(input.mimetype));
    if (!matched) return;
    for (const kind of matched.kinds) {
      try {
        await this.queue.enqueue({
          sessionId: input.sessionId,
          sourceRef: input.sourceRef,
          kind,
          messageId: input.messageId,
        });
      } catch (err) {
        this.logger.warn({ err, kind }, 'enqueue media pipeline failed');
      }
    }
  }

  async transcodeOutbound(input: {
    sessionId: string;
    sourceRef: string;
    mimetype: string;
    timeoutMs: number;
  }): Promise<string | null> {
    if (!this.rules.enabled) return null;
    let kind: MediaJobKind | null = null;
    if (/^audio\//i.test(input.mimetype)) kind = 'TRANSCODE_AUDIO';
    else if (/^video\//i.test(input.mimetype)) kind = 'TRANSCODE_VIDEO';
    else if (/^image\//i.test(input.mimetype)) kind = 'TRANSCODE_IMAGE';
    if (!kind) return null;
    return this.queue.runSync(
      { sessionId: input.sessionId, sourceRef: input.sourceRef, kind },
      input.timeoutMs,
    );
  }
}

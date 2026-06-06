import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { MediaPipelineService } from '../../src/services/media-pipeline.service.js';
import type {
  IMediaPipelineQueue,
  MediaPipelineEnqueueInput,
} from '../../src/core/ports/media-pipeline-queue.js';

class FakeQueue implements IMediaPipelineQueue {
  enqueued: MediaPipelineEnqueueInput[] = [];
  async enqueue(input: MediaPipelineEnqueueInput): Promise<{ jobId: string }> {
    this.enqueued.push(input);
    return { jobId: 'job1' };
  }
  async runSync(input: MediaPipelineEnqueueInput, _t: number): Promise<string | null> {
    this.enqueued.push(input);
    return 'out1';
  }
  async close(): Promise<void> {}
}

const logger = pino({ level: 'silent' });

describe('MediaPipelineService.onInbound', () => {
  it('enqueues THUMBNAIL for image', async () => {
    const q = new FakeQueue();
    const svc = new MediaPipelineService(q, logger, { enabled: true });
    await svc.onInbound({
      sessionId: 's1',
      sourceRef: 'src',
      mimetype: 'image/jpeg',
      messageId: 'm1',
    });
    expect(q.enqueued.map((j) => j.kind)).toEqual(['THUMBNAIL']);
  });

  it('enqueues THUMBNAIL + TRANSCODE_VIDEO for video', async () => {
    const q = new FakeQueue();
    const svc = new MediaPipelineService(q, logger, { enabled: true });
    await svc.onInbound({
      sessionId: 's1',
      sourceRef: 'src',
      mimetype: 'video/mp4',
      messageId: 'm1',
    });
    expect(q.enqueued.map((j) => j.kind).sort()).toEqual(['THUMBNAIL', 'TRANSCODE_VIDEO']);
  });

  it('enqueues TRANSCODE_AUDIO for audio', async () => {
    const q = new FakeQueue();
    const svc = new MediaPipelineService(q, logger, { enabled: true });
    await svc.onInbound({
      sessionId: 's1',
      sourceRef: 'src',
      mimetype: 'audio/ogg',
      messageId: 'm1',
    });
    expect(q.enqueued.map((j) => j.kind)).toEqual(['TRANSCODE_AUDIO']);
  });

  it('skips when disabled', async () => {
    const q = new FakeQueue();
    const svc = new MediaPipelineService(q, logger, { enabled: false });
    await svc.onInbound({
      sessionId: 's1',
      sourceRef: 'src',
      mimetype: 'image/jpeg',
      messageId: 'm1',
    });
    expect(q.enqueued).toHaveLength(0);
  });

  it('skips for application/* mimetypes', async () => {
    const q = new FakeQueue();
    const svc = new MediaPipelineService(q, logger, { enabled: true });
    await svc.onInbound({
      sessionId: 's1',
      sourceRef: 'src',
      mimetype: 'application/pdf',
      messageId: 'm1',
    });
    expect(q.enqueued).toHaveLength(0);
  });
});

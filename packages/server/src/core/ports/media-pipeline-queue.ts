import type { MediaJobKind } from './v2-repos.js';

export interface MediaPipelineEnqueueInput {
  sessionId: string;
  sourceRef: string;
  kind: MediaJobKind;
  /** When set, mark the inbound message thumbnail/transcoded URL when done. */
  messageId?: string | null;
}

export interface IMediaPipelineQueue {
  enqueue(input: MediaPipelineEnqueueInput): Promise<{ jobId: string }>;
  /** Sync run for outbound transcode (?transcode=1). Returns output ref or null. */
  runSync(input: MediaPipelineEnqueueInput, timeoutMs: number): Promise<string | null>;
  close(): Promise<void>;
}

import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import type { IMediaStore } from '../../core/ports/media-store.js';
import type { IMediaJobRepo, MediaJobKind } from '../../core/ports/v2-repos.js';
import { AppError } from '../../core/errors.js';

export interface PipelineRunInput {
  jobId: string;
  sessionId: string;
  sourceRef: string;
  kind: MediaJobKind;
  messageId: string | null;
  mediaStore: IMediaStore;
  jobRepo: IMediaJobRepo;
  ffmpegPath: string;
  maxBytes: number;
  jobTimeoutMs: number;
}

export interface PipelineResult {
  outputRef: string | null;
  durationMs: number;
}

export async function runPipelineJob(input: PipelineRunInput): Promise<PipelineResult> {
  const startedAt = Date.now();
  await input.jobRepo.setRunning(input.jobId);
  try {
    const src = await input.mediaStore.get(input.sourceRef);
    if (!src) {
      await input.jobRepo.setFailed(input.jobId, 'source media not found');
      return { outputRef: null, durationMs: Date.now() - startedAt };
    }
    if (src.bytes.length > input.maxBytes && input.kind !== 'THUMBNAIL') {
      await input.jobRepo.setFailed(input.jobId, 'source exceeds pipeline max bytes');
      return { outputRef: null, durationMs: Date.now() - startedAt };
    }
    const out = await runJob(input.kind, src.bytes, src.mimetype, input.ffmpegPath, input.jobTimeoutMs);
    if (!out) {
      await input.jobRepo.setFailed(input.jobId, 'pipeline produced no output');
      return { outputRef: null, durationMs: Date.now() - startedAt };
    }
    const ref = await input.mediaStore.put({
      sessionId: input.sessionId,
      bytes: out.bytes,
      mimetype: out.mimetype,
      ext: out.ext,
    });
    const durationMs = Date.now() - startedAt;
    await input.jobRepo.setDone(input.jobId, ref.id, durationMs);
    return { outputRef: ref.id, durationMs };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await input.jobRepo.setFailed(input.jobId, msg);
    throw AppError.wppInternal(msg, err);
  }
}

interface PipelineOutput {
  bytes: Buffer;
  mimetype: string;
  ext: string;
}

async function runJob(
  kind: MediaJobKind,
  input: Buffer,
  inputMime: string,
  ffmpegPath: string,
  timeoutMs: number,
): Promise<PipelineOutput | null> {
  switch (kind) {
    case 'THUMBNAIL':
      return runThumbnail(input, inputMime, ffmpegPath, timeoutMs);
    case 'TRANSCODE_AUDIO':
      return runFfmpeg(
        input,
        ffmpegPath,
        ['-vn', '-c:a', 'libopus', '-b:a', '32k', '-ac', '1', '-application', 'voip', '-f', 'ogg'],
        'audio/ogg',
        'ogg',
        timeoutMs,
      );
    case 'TRANSCODE_VIDEO':
      return runFfmpeg(
        input,
        ffmpegPath,
        [
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '28',
          '-movflags',
          '+faststart',
          '-c:a',
          'aac',
          '-b:a',
          '96k',
          '-f',
          'mp4',
        ],
        'video/mp4',
        'mp4',
        timeoutMs,
      );
    case 'TRANSCODE_IMAGE': {
      const out = await sharp(input).rotate().webp({ quality: 80 }).toBuffer();
      return { bytes: out, mimetype: 'image/webp', ext: 'webp' };
    }
    default:
      return null;
  }
}

async function runThumbnail(
  input: Buffer,
  mimetype: string,
  ffmpegPath: string,
  timeoutMs: number,
): Promise<PipelineOutput> {
  if (mimetype.startsWith('image/')) {
    const out = await sharp(input)
      .rotate()
      .resize({ width: 320, height: 320, fit: 'inside' })
      .webp({ quality: 75 })
      .toBuffer();
    return { bytes: out, mimetype: 'image/webp', ext: 'webp' };
  }
  // assume video
  const out = await runFfmpeg(
    input,
    ffmpegPath,
    ['-ss', '1', '-frames:v', '1', '-vf', 'scale=320:-1', '-f', 'image2'],
    'image/jpeg',
    'jpg',
    timeoutMs,
  );
  if (!out) throw new Error('thumbnail extraction failed');
  return out;
}

async function runFfmpeg(
  input: Buffer,
  ffmpegPath: string,
  outputFlags: string[],
  outputMime: string,
  outputExt: string,
  timeoutMs: number,
): Promise<PipelineOutput | null> {
  const tmp = await mkdtemp(join(tmpdir(), 'wapi-pipeline-'));
  const inPath = join(tmp, 'in.bin');
  const outPath = join(tmp, `out.${outputExt}`);
  try {
    await writeFile(inPath, input);
    await new Promise<void>((resolve, reject) => {
      const args = ['-y', '-i', inPath, ...outputFlags, outPath];
      const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      const stderr: Buffer[] = [];
      child.stderr.on('data', (c: Buffer) => stderr.push(c));
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('ffmpeg timeout'));
      }, timeoutMs);
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exit ${code}: ${Buffer.concat(stderr).toString().slice(0, 4000)}`));
      });
    });
    const bytes = await readFile(outPath);
    return { bytes, mimetype: outputMime, ext: outputExt };
  } finally {
    await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
  }
}

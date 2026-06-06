import { createHash, createHmac, randomUUID } from 'node:crypto';
import { mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type {
  IMediaStore,
  MediaRef,
  PutMediaInput,
} from '../../core/ports/media-store.js';
import { AppError } from '../../core/errors.js';
import type { Env } from '../../env.js';

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/3gpp': '3gp',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'application/octet-stream': 'bin',
};

export class FsMediaStore implements IMediaStore {
  constructor(private readonly env: Pick<Env, 'MEDIA_DIR' | 'MEDIA_BASE_URL' | 'MEDIA_SIGNING_KEY' | 'MEDIA_MAX_BYTES'>) {}

  async put(input: PutMediaInput): Promise<MediaRef> {
    if (input.bytes.length > this.env.MEDIA_MAX_BYTES) {
      throw AppError.mediaTooLarge(input.bytes.length, this.env.MEDIA_MAX_BYTES);
    }
    const id = randomUUID();
    const ext = input.ext ?? MIME_EXT[input.mimetype] ?? 'bin';
    const sha256 = createHash('sha256').update(input.bytes).digest('hex');
    const path = this.pathFor(id, ext, input.sessionId);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, input.bytes);
    await writeFile(`${path}.meta`, JSON.stringify({ mimetype: input.mimetype, ext, sha256 }));
    const url = this.signedUrl(id, input.mimetype);
    return {
      id,
      url,
      mimetype: input.mimetype,
      size: input.bytes.length,
      sha256,
    };
  }

  async get(id: string): Promise<{ bytes: Buffer; mimetype: string } | null> {
    const found = await this.locate(id);
    if (!found) return null;
    const bytes = await readFile(found.path);
    return { bytes, mimetype: found.meta.mimetype };
  }

  async delete(id: string): Promise<void> {
    const found = await this.locate(id);
    if (!found) return;
    await unlink(found.path).catch(() => undefined);
    await unlink(`${found.path}.meta`).catch(() => undefined);
  }

  signedUrl(id: string, mimetype: string, ttlSec = 3600): string {
    const exp = Math.floor(Date.now() / 1000) + ttlSec;
    const sig = this.sign(id, exp);
    const u = new URL(this.env.MEDIA_BASE_URL);
    u.pathname = `/v1/media/${id}`;
    u.searchParams.set('exp', String(exp));
    u.searchParams.set('sig', sig);
    u.searchParams.set('ct', mimetype);
    return u.toString();
  }

  verifySignedUrl(id: string, exp: number, sig: string): boolean {
    if (Number.isNaN(exp) || exp * 1000 < Date.now()) return false;
    const expected = this.sign(id, exp);
    if (expected.length !== sig.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) {
      diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
    }
    return diff === 0;
  }

  private sign(id: string, exp: number): string {
    return createHmac('sha256', this.env.MEDIA_SIGNING_KEY).update(`${id}.${exp}`).digest('hex');
  }

  private pathFor(id: string, ext: string, sessionId: string): string {
    const now = new Date();
    const yyyy = String(now.getUTCFullYear());
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    return join(this.env.MEDIA_DIR, sessionId, yyyy, mm, `${id}.${ext}`);
  }

  /** locate by scanning common dirs; meta sidecar holds mimetype + ext */
  private async locate(
    id: string,
  ): Promise<{ path: string; meta: { mimetype: string; ext: string; sha256: string } } | null> {
    const { readdir } = await import('node:fs/promises');
    const root = this.env.MEDIA_DIR;
    const stack: string[] = [root];
    while (stack.length) {
      const dir = stack.pop()!;
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        const p = join(dir, e.name);
        if (e.isDirectory()) {
          stack.push(p);
        } else if (e.isFile() && e.name.startsWith(`${id}.`) && !e.name.endsWith('.meta')) {
          try {
            await stat(p);
            const meta = JSON.parse(await readFile(`${p}.meta`, 'utf8'));
            return { path: p, meta };
          } catch {
            return null;
          }
        }
      }
    }
    return null;
  }
}

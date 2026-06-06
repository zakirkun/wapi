import { AppError } from '../core/errors.js';
import type { IMediaStore, MediaRef } from '../core/ports/media-store.js';

/**
 * Wraps the media store. Service callers should always go through this so size limits
 * and retrieval rules stay consistent.
 */
export class MediaService {
  constructor(private readonly store: IMediaStore) {}

  put(sessionId: string, bytes: Buffer, mimetype: string, ext?: string): Promise<MediaRef> {
    return this.store.put({ sessionId, bytes, mimetype, ext });
  }

  async fetchSigned(id: string, exp: number, sig: string): Promise<{ bytes: Buffer; mimetype: string }> {
    if (!this.store.verifySignedUrl(id, exp, sig)) {
      throw AppError.unauthorized('invalid or expired media signature');
    }
    const got = await this.store.get(id);
    if (!got) throw AppError.mediaNotFound();
    return got;
  }
}

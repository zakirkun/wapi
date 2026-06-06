/** Storage for inbound/outbound media bytes. */
export interface MediaRef {
  /** Opaque storage id (also DB primary key, used in signed URL). */
  id: string;
  /** Public URL with signed query params (already includes signature). */
  url: string;
  mimetype: string;
  size: number;
  sha256: string;
}

export interface PutMediaInput {
  sessionId: string;
  bytes: Buffer;
  mimetype: string;
  ext?: string;
}

export interface IMediaStore {
  put(input: PutMediaInput): Promise<MediaRef>;
  get(id: string): Promise<{ bytes: Buffer; mimetype: string } | null>;
  delete(id: string): Promise<void>;
  /** Build a signed URL for an existing id. Used when persisting. */
  signedUrl(id: string, mimetype: string, ttlSec?: number): string;
  verifySignedUrl(id: string, exp: number, sig: string): boolean;
}

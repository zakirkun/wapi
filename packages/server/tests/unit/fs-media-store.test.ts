import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FsMediaStore } from '../../src/infra/media/fs-media-store.js';

describe('FsMediaStore', () => {
  it('puts, signs, gets, verifies', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wapi-media-'));
    try {
      const store = new FsMediaStore({
        MEDIA_DIR: dir,
        MEDIA_BASE_URL: 'http://localhost:3000',
        MEDIA_SIGNING_KEY: 'unit-test-signing-key',
        MEDIA_MAX_BYTES: 10_000_000,
      });

      const ref = await store.put({
        sessionId: 'sess1',
        bytes: Buffer.from('hello world'),
        mimetype: 'text/plain',
      });
      expect(ref.size).toBe(11);

      const u = new URL(ref.url);
      const exp = Number(u.searchParams.get('exp'));
      const sig = u.searchParams.get('sig')!;
      expect(store.verifySignedUrl(ref.id, exp, sig)).toBe(true);
      expect(store.verifySignedUrl(ref.id, exp, 'bad')).toBe(false);

      const got = await store.get(ref.id);
      expect(got?.bytes.toString()).toBe('hello world');
      expect(got?.mimetype).toBe('text/plain');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('rejects oversize media', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wapi-media-'));
    try {
      const store = new FsMediaStore({
        MEDIA_DIR: dir,
        MEDIA_BASE_URL: 'http://localhost:3000',
        MEDIA_SIGNING_KEY: 'k',
        MEDIA_MAX_BYTES: 4,
      });
      await expect(
        store.put({ sessionId: 's1', bytes: Buffer.from('toolong'), mimetype: 'text/plain' }),
      ).rejects.toThrow(/MEDIA_TOO_LARGE|exceeds/i);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

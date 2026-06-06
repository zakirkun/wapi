import { describe, expect, it } from 'vitest';
import { AppError, isAppError } from '../../src/core/errors.js';

describe('AppError', () => {
  it('builds known errors with status codes', () => {
    const e = AppError.sessionNotFound('abc');
    expect(e.code).toBe('SESSION_NOT_FOUND');
    expect(e.status).toBe(404);
    expect(e.message).toContain('abc');
    expect(isAppError(e)).toBe(true);
  });

  it('media too large includes sizes', () => {
    const e = AppError.mediaTooLarge(2000, 1000);
    expect(e.status).toBe(413);
    expect(e.message).toMatch(/2000.*1000/);
  });
});

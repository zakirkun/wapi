import type { tokenStore } from '@wppconnect-team/wppconnect';
import type { ISessionTokenRepo } from '../../core/ports/repos.js';

/**
 * Postgres-backed wppconnect TokenStore. Persists session token blob in `SessionToken` table.
 * Session row must exist before tokens are written (FK).
 */
export class PgTokenStore implements tokenStore.TokenStore {
  constructor(private readonly repo: ISessionTokenRepo) {}

  async getToken(sessionName: string): Promise<tokenStore.SessionToken | undefined> {
    const data = await this.repo.get(sessionName);
    return (data ?? undefined) as tokenStore.SessionToken | undefined;
  }

  async setToken(
    sessionName: string,
    tokenData: tokenStore.SessionToken | null,
  ): Promise<boolean> {
    if (!tokenData) return false;
    try {
      await this.repo.set(sessionName, tokenData);
      return true;
    } catch {
      return false;
    }
  }

  async removeToken(sessionName: string): Promise<boolean> {
    try {
      await this.repo.remove(sessionName);
      return true;
    } catch {
      return false;
    }
  }

  async listTokens(): Promise<string[]> {
    return this.repo.list();
  }
}

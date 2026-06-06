import type { IWppGateway } from '../core/ports/index.js';
import type { PresenceInput, ProfileSetInput } from '../core/ports/wpp-gateway.js';

export class ProfileService {
  constructor(private readonly gateway: IWppGateway) {}

  get(sessionId: string): ReturnType<IWppGateway['getProfile']> {
    return this.gateway.getProfile(sessionId);
  }

  set(sessionId: string, input: ProfileSetInput): Promise<void> {
    return this.gateway.setProfile(sessionId, input);
  }

  setPresence(sessionId: string, input: PresenceInput): Promise<void> {
    return this.gateway.setPresence(sessionId, input);
  }
}

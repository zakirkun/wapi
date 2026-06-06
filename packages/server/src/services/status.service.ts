import type { IWppGateway } from '../core/ports/index.js';
import type { StatusPostInput } from '../core/ports/wpp-gateway.js';

export class StatusService {
  constructor(private readonly gateway: IWppGateway) {}

  post(sessionId: string, input: StatusPostInput): Promise<{ waId: string }> {
    return this.gateway.postStatus(sessionId, input);
  }
}

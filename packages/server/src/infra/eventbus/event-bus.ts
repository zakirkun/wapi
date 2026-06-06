import { EventEmitter } from 'node:events';
import type { DomainEvents } from '../../core/domain/index.js';
import type { EventListener, IEventBus } from '../../core/ports/event-bus.js';

export class NodeEventBus implements IEventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  emit<K extends keyof DomainEvents>(name: K, payload: DomainEvents[K]): void {
    this.emitter.emit(name, payload);
  }

  on<K extends keyof DomainEvents>(name: K, listener: EventListener<K>): void {
    this.emitter.on(name, listener as (payload: unknown) => void);
  }

  off<K extends keyof DomainEvents>(name: K, listener: EventListener<K>): void {
    this.emitter.off(name, listener as (payload: unknown) => void);
  }
}

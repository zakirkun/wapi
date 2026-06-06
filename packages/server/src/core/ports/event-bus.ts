import type { DomainEvents } from '../domain/index.js';

export type EventListener<K extends keyof DomainEvents> = (payload: DomainEvents[K]) => void;

export interface IEventBus {
  emit<K extends keyof DomainEvents>(name: K, payload: DomainEvents[K]): void;
  on<K extends keyof DomainEvents>(name: K, listener: EventListener<K>): void;
  off<K extends keyof DomainEvents>(name: K, listener: EventListener<K>): void;
}

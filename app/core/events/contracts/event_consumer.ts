import type { DomainEvent } from './domain_event.ts'

export interface EventConsumer<T = any> {
  consumerName: string
  eventTypes: string[]
  handle(event: DomainEvent<T>, trx?: any): Promise<void>
}

import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import OutboxEvent from '../models/outbox_event.ts'
import type { DomainEvent, CreateEventOptions } from '../contracts/domain_event.ts'

export class OutboxPublisher {
  /**
   * Publish domain event atomically inside an active transaction
   */
  async publish<T = Record<string, any>>(
    event: Omit<DomainEvent<T>, 'eventId'> & { eventId?: string },
    trx?: any,
    options?: CreateEventOptions
  ): Promise<OutboxEvent> {
    const outbox = new OutboxEvent()
    outbox.fill({
      eventId: event.eventId || randomUUID(),
      eventType: event.eventType,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
      aggregateVersion: event.aggregateVersion ?? 1,
      payload: typeof event.payload === 'string' ? event.payload : JSON.stringify(event.payload),
      status: 'pending',
      attemptCount: 0,
      maxAttempts: options?.maxAttempts ?? 5,
      availableAt: options?.availableAt ?? DateTime.now(),
    })

    if (trx) {
      outbox.useTransaction(trx)
    }
    await outbox.save()
    return outbox
  }
}

export const outboxPublisher = new OutboxPublisher()

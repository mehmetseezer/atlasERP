import { DateTime } from 'luxon'
import OutboxEvent from '../models/outbox_event.ts'
import EventConsumption from '../models/event_consumption.ts'
import type { EventConsumer } from '../contracts/event_consumer.ts'
import type { DomainEvent } from '../contracts/domain_event.ts'

export class OutboxWorker {
  private consumers: Map<string, EventConsumer[]> = new Map()

  /**
   * Register an event consumer or legacy handler
   */
  registerConsumer(
    consumerOrType: EventConsumer | string,
    legacyName?: string,
    legacyHandler?: (event: OutboxEvent, payload: any) => Promise<void>
  ): void {
    if (typeof consumerOrType === 'string' && legacyName && legacyHandler) {
      const eventType = consumerOrType
      const consumer: EventConsumer = {
        consumerName: legacyName,
        eventTypes: [eventType],
        handle: async (event: DomainEvent) => {
          const outboxModel = new OutboxEvent()
          outboxModel.fill({
            eventId: event.eventId,
            eventType: event.eventType,
            aggregateType: event.aggregateType,
            aggregateId: event.aggregateId,
            aggregateVersion: event.aggregateVersion,
            payload:
              typeof event.payload === 'string' ? event.payload : JSON.stringify(event.payload),
          })
          await legacyHandler(outboxModel, event.payload)
        },
      }
      if (!this.consumers.has(eventType)) {
        this.consumers.set(eventType, [])
      }
      const list = this.consumers.get(eventType)!
      if (!list.some((c) => c.consumerName === consumer.consumerName)) {
        list.push(consumer)
      }
      return
    }

    const consumer = consumerOrType as EventConsumer
    for (const eventType of consumer.eventTypes) {
      if (!this.consumers.has(eventType)) {
        this.consumers.set(eventType, [])
      }
      const list = this.consumers.get(eventType)!
      if (!list.some((c) => c.consumerName === consumer.consumerName)) {
        list.push(consumer)
      }
    }
  }

  /**
   * Check whether a consumer with the given name is registered for an event type
   */
  hasConsumer(eventType: string, consumerName: string): boolean {
    const list = this.consumers.get(eventType) || []
    return list.some((c) => c.consumerName === consumerName)
  }

  /**
   * Helper to write an event into the outbox directly
   */
  async createEvent(
    dto: {
      eventType: string
      aggregateType: string
      aggregateId: number
      aggregateVersion?: number
      payload: Record<string, any>
    },
    trx?: any
  ): Promise<OutboxEvent> {
    const { outboxPublisher } = await import('./outbox_publisher.ts')
    return outboxPublisher.publish(
      {
        eventType: dto.eventType,
        aggregateType: dto.aggregateType,
        aggregateId: dto.aggregateId,
        aggregateVersion: dto.aggregateVersion ?? 1,
        payload: dto.payload,
      },
      trx
    )
  }

  /**
   * Convenient alias for tests and background workers
   */
  async processPending(batchSize: number = 50): Promise<number> {
    const res = await this.processPendingEvents(batchSize)
    return res.processed
  }

  /**
   * Process pending outbox events with lease recovery and consumer idempotency
   */
  async processPendingEvents(
    batchSize: number = 50
  ): Promise<{ processed: number; failed: number; skipped: number }> {
    const now = DateTime.now()
    const nowIso = now.toISO()!
    const nowSql = now.toSQL()!

    // Fetch pending or expired lease processing events
    const events = await OutboxEvent.query()
      .where((q) => {
        q.where('status', 'pending').andWhere((sq) => {
          sq.where('available_at', '<=', nowIso).orWhere('available_at', '<=', nowSql)
        })
      })
      .orWhere((q) => {
        q.where('status', 'processing').andWhere((sq) => {
          sq.where('locked_until', '<=', nowIso).orWhere('locked_until', '<=', nowSql)
        })
      })
      .orderBy('aggregate_id', 'asc')
      .orderBy('aggregate_version', 'asc')
      .orderBy('id', 'asc')
      .limit(batchSize)

    let processed = 0
    let failed = 0
    let skipped = 0

    for (const event of events) {
      // Lease lock the event for 60 seconds
      event.status = 'processing'
      event.processingStartedAt = DateTime.now()
      event.lockedUntil = DateTime.now().plus({ seconds: 60 })
      await event.save()

      const targetConsumers = this.consumers.get(event.eventType) || []

      if (targetConsumers.length === 0) {
        event.status = 'processed'
        event.processedAt = DateTime.now()
        event.lockedUntil = null
        await event.save()
        skipped++
        continue
      }

      let hasError = false
      let errorMessage: string | null = null

      const domainEvent: DomainEvent = {
        eventId: event.eventId,
        eventType: event.eventType,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        aggregateVersion: event.aggregateVersion,
        payload: event.parsedPayload,
        occurredAt: event.createdAt,
      }

      for (const consumer of targetConsumers) {
        try {
          // Idempotency check: Has this consumer already processed this event?
          const existingConsumption = await EventConsumption.query()
            .where('consumer_name', consumer.consumerName)
            .where('event_id', event.eventId)
            .first()

          if (existingConsumption) {
            continue
          }

          // Execute consumer handler
          await consumer.handle(domainEvent)

          // Record successful consumption
          await EventConsumption.create({
            consumerName: consumer.consumerName,
            eventId: event.eventId,
            processedAt: DateTime.now(),
          })
        } catch (err: any) {
          hasError = true
          errorMessage = err?.message || 'Consumer execution failed'
          break
        }
      }

      if (hasError) {
        event.attemptCount += 1
        event.lastError = errorMessage
        event.lockedUntil = null

        if (event.attemptCount >= event.maxAttempts) {
          event.status = 'failed'
        } else {
          event.status = 'pending'
          // Exponential backoff
          const delaySeconds = Math.pow(2, event.attemptCount) * 5
          event.availableAt = DateTime.now().plus({ seconds: delaySeconds })
        }
        await event.save()
        failed++
      } else {
        event.status = 'processed'
        event.processedAt = DateTime.now()
        event.lockedUntil = null
        event.lastError = null
        await event.save()
        processed++
      }
    }

    return { processed, failed, skipped }
  }
}

export const coreOutboxWorker = new OutboxWorker()
export const outboxWorker = coreOutboxWorker

import { DateTime } from 'luxon'
import { outboxPublisher } from '../../../app/core/events/outbox/outbox_publisher.ts'

export type CsmOperationalEventType =
  | 'work_item.created'
  | 'work_item.queue_changed'
  | 'work_item.assigned'
  | 'work_item.reassigned'
  | 'work_item.first_response'
  | 'work_item.status_changed'
  | 'work_item.resolved'
  | 'work_item.reopened'
  | 'sla.warning'
  | 'sla.breached'
  | 'ola.breached'
  | 'entitlement.consumed'
  | 'entitlement.exhausted'

export class CsmEventService {
  /**
   * Publishes an idempotent, auditable CSM operational domain event into Atlas Transactional Outbox.
   * When `trx` is passed, the event is committed atomically with the database mutation.
   */
  async emit(
    eventType: CsmOperationalEventType,
    aggregateId: string | number,
    payload: Record<string, unknown>,
    options?: {
      companyId: number
      trx?: unknown
      eventId?: string
      aggregateType?: string
    }
  ): Promise<void> {
    await outboxPublisher.publish(
      {
        eventId: options?.eventId,
        eventType,
        aggregateType: options?.aggregateType || 'csm_work_item',
        aggregateId: Number(aggregateId),
        aggregateVersion: 1,
        occurredAt: DateTime.now(),
        payload: {
          companyId: options?.companyId,
          ...payload,
        },
      },
      options?.trx
    )
  }
}

export default new CsmEventService()

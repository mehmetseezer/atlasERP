import { coreOutboxWorker, OutboxWorker } from '../../../app/core/events/outbox/outbox_worker.ts'
import type OutboxEvent from '../../../app/core/events/models/outbox_event.ts'

export type EventHandler = (event: OutboxEvent, payload: any) => Promise<void>

export interface CreateOutboxEventDto {
  eventType: string
  aggregateType: string
  aggregateId: number
  aggregateVersion?: number
  payload: Record<string, any>
}

export const outboxWorker = coreOutboxWorker
export { OutboxWorker }

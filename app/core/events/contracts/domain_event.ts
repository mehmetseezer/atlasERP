import { type DateTime } from 'luxon'

export interface DomainEvent<T = Record<string, any>> {
  eventId: string
  eventType: string
  aggregateType: string
  aggregateId: number
  aggregateVersion: number
  payload: T
  occurredAt?: DateTime
}

export interface CreateEventOptions {
  availableAt?: DateTime
  maxAttempts?: number
}

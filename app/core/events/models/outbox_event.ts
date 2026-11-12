import { BaseModel, column } from '@adonisjs/lucid/orm'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../utils/date_helper.ts'

export type OutboxStatus = 'pending' | 'processing' | 'processed' | 'completed' | 'failed'

export default class OutboxEvent extends BaseModel {
  static table = 'outbox_events'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'event_id' })
  declare eventId: string

  @column({ columnName: 'event_type' })
  declare eventType: string

  @column({ columnName: 'aggregate_type' })
  declare aggregateType: string

  @column({ columnName: 'aggregate_id' })
  declare aggregateId: number

  @column({ columnName: 'aggregate_version' })
  declare aggregateVersion: number

  @column()
  declare payload: string

  @column()
  declare status: OutboxStatus

  @column({ columnName: 'attempt_count' })
  declare attemptCount: number

  get retryCount(): number {
    return this.attemptCount
  }
  set retryCount(val: number) {
    this.attemptCount = val
  }

  @column({ columnName: 'max_attempts' })
  declare maxAttempts: number

  @column.dateTime({ consume: (v) => safeDateTime(v) })
  declare availableAt: DateTime

  @column.dateTime({ columnName: 'locked_until', consume: (v) => safeDateTime(v) })
  declare lockedUntil: DateTime | null

  @column.dateTime({ columnName: 'processing_started_at', consume: (v) => safeDateTime(v) })
  declare processingStartedAt: DateTime | null

  @column.dateTime({ columnName: 'processed_at', consume: (v) => safeDateTime(v) })
  declare processedAt: DateTime | null

  @column({ columnName: 'last_error' })
  declare lastError: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  get parsedPayload(): Record<string, any> {
    try {
      return JSON.parse(this.payload)
    } catch {
      return {}
    }
  }
}

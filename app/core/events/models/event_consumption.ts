import { BaseModel, column } from '@adonisjs/lucid/orm'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../utils/date_helper.ts'

export default class EventConsumption extends BaseModel {
  static table = 'event_consumptions'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'consumer_name' })
  declare consumerName: string

  @column({ columnName: 'event_id' })
  declare eventId: string

  @column.dateTime({ columnName: 'processed_at', consume: (v) => safeDateTime(v) })
  declare processedAt: DateTime

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime
}

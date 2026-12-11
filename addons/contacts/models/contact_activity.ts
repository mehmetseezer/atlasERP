import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Contact from './contact.ts'

export default class ContactActivity extends BaseModel {
  static table = 'contact_activities'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'contact_id' })
  declare contactId: number

  @column({ columnName: 'activity_type' })
  declare activityType: string

  @column()
  declare subject: string

  @column()
  declare description: string | null

  @column({ columnName: 'user_id' })
  declare userId: number | null

  @column({ columnName: 'metadata_json' })
  declare metadataJson: string | null

  @belongsTo(() => Contact, { foreignKey: 'contactId' })
  declare contact: BelongsTo<typeof Contact>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime
}

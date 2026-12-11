import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import type { RelationshipType } from '../constants.ts'
import Contact from './contact.ts'

export default class ContactRelationship extends BaseModel {
  static table = 'contact_relationships'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'source_contact_id' })
  declare sourceContactId: number

  @column({ columnName: 'target_contact_id' })
  declare targetContactId: number

  @column({ columnName: 'relationship_type' })
  declare relationshipType: RelationshipType

  @column({ columnName: 'role_title' })
  declare roleTitle: string | null

  @column({ columnName: 'is_primary', consume: (v) => Boolean(v) })
  declare isPrimary: boolean

  @column()
  declare notes: string | null

  @belongsTo(() => Contact, { foreignKey: 'sourceContactId' })
  declare sourceContact: BelongsTo<typeof Contact>

  @belongsTo(() => Contact, { foreignKey: 'targetContactId' })
  declare targetContact: BelongsTo<typeof Contact>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

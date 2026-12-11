import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import type { ContactRoleCode } from '../constants.ts'
import Contact from './contact.ts'

export default class ContactRole extends BaseModel {
  static table = 'contact_roles'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'contact_id' })
  declare contactId: number

  @column({ columnName: 'role_code' })
  declare roleCode: ContactRoleCode

  @column({ columnName: 'is_active', consume: (v) => Boolean(v) })
  declare isActive: boolean

  @column({ columnName: 'valid_from' })
  declare validFrom: string | null

  @column({ columnName: 'valid_to' })
  declare validTo: string | null

  @column()
  declare notes: string | null

  @belongsTo(() => Contact, { foreignKey: 'contactId' })
  declare contact: BelongsTo<typeof Contact>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

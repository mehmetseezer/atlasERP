import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import type { AddressType } from '../constants.ts'
import Contact from './contact.ts'

export default class ContactAddress extends BaseModel {
  static table = 'contact_addresses'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'contact_id' })
  declare contactId: number

  @column()
  declare label: string

  @column({ columnName: 'address_type' })
  declare addressType: AddressType

  @column({ columnName: 'is_primary', consume: (v) => Boolean(v) })
  declare isPrimary: boolean

  @column()
  declare country: string

  @column()
  declare city: string | null

  @column()
  declare district: string | null

  @column({ columnName: 'postal_code' })
  declare postalCode: string | null

  @column({ columnName: 'address_line_1' })
  declare addressLine1: string

  @column({ columnName: 'address_line_2' })
  declare addressLine2: string | null

  @column()
  declare phone: string | null

  @column()
  declare email: string | null

  @column({ columnName: 'delivery_notes' })
  declare deliveryNotes: string | null

  @belongsTo(() => Contact, { foreignKey: 'contactId' })
  declare contact: BelongsTo<typeof Contact>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

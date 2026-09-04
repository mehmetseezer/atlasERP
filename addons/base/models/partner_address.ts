import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Partner from './partner.ts'
import Country from './country.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export type AddressType = 'invoice' | 'delivery' | 'contact' | 'other'

export default class PartnerAddress extends BaseModel {
  static table = 'partner_addresses'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'partner_id' })
  declare partnerId: number

  @column()
  declare type: AddressType

  @column()
  declare title: string | null

  @column({ columnName: 'address_line_1' })
  declare addressLine1: string

  @column({ columnName: 'address_line_2' })
  declare addressLine2: string | null

  @column()
  declare city: string | null

  @column()
  declare district: string | null

  @column({ columnName: 'postal_code' })
  declare postalCode: string | null

  @column({ columnName: 'country_id' })
  declare countryId: number | null

  @column({ columnName: 'is_default' })
  declare isDefault: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Partner, { foreignKey: 'partnerId' })
  declare partner: BelongsTo<typeof Partner>

  @belongsTo(() => Country, { foreignKey: 'countryId' })
  declare country: BelongsTo<typeof Country>

  get fullAddress(): string {
    const parts = [
      this.addressLine1,
      this.addressLine2,
      this.district,
      this.city,
      this.postalCode,
    ].filter(Boolean)
    return parts.join(', ')
  }
}

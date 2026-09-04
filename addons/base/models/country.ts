import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import PartnerAddress from './partner_address.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class Country extends BaseModel {
  static table = 'countries'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare code: string // 'TR', 'US', 'DE'

  @column({ columnName: 'phone_code' })
  declare phoneCode: string | null

  @column({ columnName: 'is_active' })
  declare isActive: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @hasMany(() => PartnerAddress, { foreignKey: 'countryId' })
  declare addresses: HasMany<typeof PartnerAddress>
}

import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Currency from './currency.ts'

export default class CurrencyRate extends BaseModel {
  static table = 'res_currency_rates'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'currency_id' })
  declare currencyId: number

  @column()
  declare date: string // YYYY-MM-DD

  @column({ columnName: 'forex_buying' })
  declare forexBuying: number | null

  @column({ columnName: 'forex_selling' })
  declare forexSelling: number | null

  @column({ columnName: 'banknote_buying' })
  declare banknoteBuying: number | null

  @column({ columnName: 'banknote_selling' })
  declare banknoteSelling: number | null

  @column()
  declare rate: number

  @column({ columnName: 'inverse_rate' })
  declare inverseRate: number | null

  @column()
  declare source: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Currency, {
    foreignKey: 'currencyId',
  })
  declare currency: BelongsTo<typeof Currency>
}

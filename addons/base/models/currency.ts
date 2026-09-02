import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import CurrencyRate from './currency_rate.ts'

export default class Currency extends BaseModel {
  static table = 'res_currencies'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // TRY, USD, EUR, GBP

  @column()
  declare name: string

  @column()
  declare symbol: string // ₺, $, €, £

  @column()
  declare rate: number // 1 birim baz döviz karşılığı

  @column()
  declare rounding: number

  @column({ columnName: 'is_base' })
  declare isBase: boolean

  @column({ columnName: 'is_active' })
  declare isActive: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @hasMany(() => CurrencyRate, {
    foreignKey: 'currencyId',
  })
  declare rates: HasMany<typeof CurrencyRate>
}

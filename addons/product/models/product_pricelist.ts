import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import PricelistItem from './pricelist_item.ts'

export default class ProductPricelist extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare code: string | null

  @column()
  declare currency: string

  @column({ columnName: 'discount_policy' })
  declare discountPolicy: string

  @column({ columnName: 'is_active' })
  declare isActive: boolean

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @hasMany(() => PricelistItem, {
    foreignKey: 'pricelistId',
  })
  declare items: HasMany<typeof PricelistItem>
}

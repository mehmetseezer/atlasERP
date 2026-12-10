import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import { type PricelistDiscountPolicy } from '../domain/constants.ts'
import PricelistItem from './pricelist_item.ts'

export default class ProductPricelist extends BaseModel {
  static table = 'product_pricelists'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare code: string | null

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @column()
  declare currency: string

  @column({ columnName: 'discount_policy' })
  declare discountPolicy: PricelistDiscountPolicy

  @column({ columnName: 'is_active', consume: (v) => v !== 0 && v !== false })
  declare isActive: boolean

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @hasMany(() => PricelistItem, { foreignKey: 'pricelistId' })
  declare items: HasMany<typeof PricelistItem>

  get itemCount(): number {
    return this.items?.length || 0
  }
}

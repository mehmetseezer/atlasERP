import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductPricelist from './product_pricelist.ts'
import ProductTemplate from './product_template.ts'
import ProductCategory from './product_category.ts'

export default class PricelistItem extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare pricelistId: number

  @column()
  declare productId: number | null

  @column()
  declare categoryId: number | null

  @column()
  declare minQuantity: number

  @column()
  declare computePrice: string // 'fixed' | 'percentage'

  @column()
  declare fixedPrice: number

  @column()
  declare percentDiscount: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductPricelist, {
    foreignKey: 'pricelistId',
  })
  declare pricelist: BelongsTo<typeof ProductPricelist>

  @belongsTo(() => ProductTemplate, {
    foreignKey: 'productId',
  })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => ProductCategory, {
    foreignKey: 'categoryId',
  })
  declare category: BelongsTo<typeof ProductCategory>
}

import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import { type PricelistComputePrice } from '../constants.ts'
import ProductPricelist from './product_pricelist.ts'
import ProductTemplate from './product_template.ts'
import ProductCategory from './product_category.ts'

export default class PricelistItem extends BaseModel {
  static table = 'pricelist_items'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'pricelist_id' })
  declare pricelistId: number

  @column({ columnName: 'product_id' })
  declare productId: number | null

  @column({ columnName: 'category_id' })
  declare categoryId: number | null

  @column({ columnName: 'min_quantity' })
  declare minQuantity: number

  @column({ columnName: 'compute_price' })
  declare computePrice: PricelistComputePrice // 'fixed' | 'percentage'

  @column({ columnName: 'fixed_price' })
  declare fixedPrice: number

  @column({ columnName: 'percent_discount' })
  declare percentDiscount: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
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

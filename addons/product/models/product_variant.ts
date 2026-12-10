import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductTemplate from './product_template.ts'

export default class ProductVariant extends BaseModel {
  static table = 'product_variants'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'combination_name' })
  declare combinationName: string

  @column()
  declare sku: string | null

  @column()
  declare barcode: string | null

  @column({ columnName: 'price_extra' })
  declare priceExtra: number

  @column({ columnName: 'cost_extra' })
  declare costExtra: number

  @column({ columnName: 'on_hand' })
  declare onHand: number

  @column({ columnName: 'is_active', consume: (v) => v !== 0 && v !== false })
  declare isActive: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>
}

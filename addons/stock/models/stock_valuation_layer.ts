import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductTemplate from '../../product/models/product_template.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class StockValuationLayer extends BaseModel {
  static table = 'stock_valuation_layers'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'stock_move_id' })
  declare stockMoveId: number | null

  @column()
  declare qty: number

  @column({ columnName: 'remaining_qty' })
  declare remainingQty: number

  @column({ columnName: 'unit_cost' })
  declare unitCost: number

  @column()
  declare value: number

  @column()
  declare method: 'avco' | 'fifo' | 'standard'

  @column()
  declare description: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>
}

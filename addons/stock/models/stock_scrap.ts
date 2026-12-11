import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductTemplate from '../../product/models/product_template.ts'
import StockLocation from './stock_location.ts'
import StockLot from './stock_lot.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class StockScrap extends BaseModel {
  static table = 'stock_scraps'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare ref: string

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'location_id' })
  declare locationId: number | null

  @column({ columnName: 'scrap_location_id' })
  declare scrapLocationId: number | null

  @column({ columnName: 'lot_id' })
  declare lotId: number | null

  @column()
  declare qty: number

  @column({ columnName: 'unit_cost' })
  declare unitCost: number

  @column({ columnName: 'total_loss' })
  declare totalLoss: number

  @column({ columnName: 'reason_code' })
  declare reasonCode: string

  @column()
  declare status: 'draft' | 'validated'

  @column()
  declare notes: string | null

  @column({ columnName: 'validated_by' })
  declare validatedBy: string | null

  @column.dateTime({ columnName: 'validated_at', consume: (v) => safeDateTime(v) })
  declare validatedAt: DateTime | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => StockLocation, { foreignKey: 'locationId' })
  declare location: BelongsTo<typeof StockLocation>

  @belongsTo(() => StockLot, { foreignKey: 'lotId' })
  declare lot: BelongsTo<typeof StockLot>
}

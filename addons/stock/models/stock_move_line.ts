import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import StockMove from './stock_move.ts'
import StockPicking from './stock_picking.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import StockLocation from './stock_location.ts'
import StockLot from './stock_lot.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export type MoveLineState = 'draft' | 'waiting' | 'confirmed' | 'assigned' | 'done' | 'cancelled'

/**
 * 📦 StockMoveLine — Physical Execution Line (Odoo stock.move.line Standard)
 * Represents detailed physical execution breakdown of a StockMove (specifying exact location, lot, and quantity).
 */
export default class StockMoveLine extends BaseModel {
  static table = 'stock_move_lines'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'move_id' })
  declare moveId: number

  @column({ columnName: 'picking_id' })
  declare pickingId: number | null

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'location_id' })
  declare locationId: number

  @column({ columnName: 'location_dest_id' })
  declare locationDestId: number

  @column()
  declare quantity: number

  @column({ columnName: 'uom_id' })
  declare uomId: number | null

  @column({ columnName: 'lot_id' })
  declare lotId: number | null

  @column()
  declare state: MoveLineState

  @column.dateTime({ columnName: 'executed_at', consume: (v) => safeDateTime(v) })
  declare executedAt: DateTime | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => StockMove, { foreignKey: 'moveId' })
  declare move: BelongsTo<typeof StockMove>

  @belongsTo(() => StockPicking, { foreignKey: 'pickingId' })
  declare picking: BelongsTo<typeof StockPicking>

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => StockLocation, { foreignKey: 'locationId' })
  declare location: BelongsTo<typeof StockLocation>

  @belongsTo(() => StockLocation, { foreignKey: 'locationDestId' })
  declare locationDest: BelongsTo<typeof StockLocation>

  @belongsTo(() => StockLot, { foreignKey: 'lotId' })
  declare lot: BelongsTo<typeof StockLot>
}

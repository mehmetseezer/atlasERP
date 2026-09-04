import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type StockMoveStatus,
  getStockMoveStatusMeta,
} from '../constants.ts'
import StockLocation from './stock_location.ts'
import ProductTemplate from '../../product/models/product_template.ts'

export default class StockMove extends BaseModel {
  static table = 'stock_moves'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare reference: string

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'product_name' })
  declare productName: string

  @column({ columnName: 'source_location_id' })
  declare sourceLocationId: number

  @column({ columnName: 'destination_location_id' })
  declare destinationLocationId: number

  @column()
  declare quantity: number

  @column()
  declare status: StockMoveStatus

  @column({ columnName: 'lot_id' })
  declare lotId: number | null

  @column({ columnName: 'lot_name' })
  declare lotName: string | null

  @column.dateTime({ columnName: 'scheduled_date', consume: (v) => safeDateTime(v) })
  declare scheduledDate: DateTime

  @column.dateTime({ columnName: 'done_date', consume: (v) => safeDateTime(v) })
  declare doneDate: DateTime | null

  @belongsTo(() => StockLocation, { foreignKey: 'sourceLocationId' })
  declare sourceLocation: BelongsTo<typeof StockLocation>

  @belongsTo(() => StockLocation, { foreignKey: 'destinationLocationId' })
  declare destinationLocation: BelongsTo<typeof StockLocation>

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime

  /**
   * 🏷️ Domain Computed Getters
   */
  get statusMeta() {
    return getStockMoveStatusMeta(this.status)
  }

  get isDone(): boolean {
    return this.status === 'done'
  }

  get isCancelled(): boolean {
    return this.status === 'cancelled'
  }
}

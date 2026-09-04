import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import StockLocation from './stock_location.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import StockLot from './stock_lot.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type StockTransferStatus,
  getStockTransferStatusMeta,
} from '../constants.ts'

export default class StockTransfer extends BaseModel {
  static table = 'stock_transfers'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare reference: string // 'TRF-2026-0001'

  @column({ columnName: 'source_location_id' })
  declare sourceLocationId: number

  @column({ columnName: 'dest_location_id' })
  declare destLocationId: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column()
  declare quantity: number

  @column()
  declare status: StockTransferStatus

  @column({ columnName: 'scheduled_date' })
  declare scheduledDate: string

  @column({ columnName: 'done_date' })
  declare doneDate: string | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @column({ columnName: 'lot_id' })
  declare lotId: number | null

  @column({ columnName: 'lot_name' })
  declare lotName: string | null

  @belongsTo(() => StockLocation, {
    foreignKey: 'sourceLocationId',
  })
  declare sourceLocation: BelongsTo<typeof StockLocation>

  @belongsTo(() => StockLocation, {
    foreignKey: 'destLocationId',
  })
  declare destLocation: BelongsTo<typeof StockLocation>

  @belongsTo(() => ProductTemplate, {
    foreignKey: 'productId',
  })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => StockLot, {
    foreignKey: 'lotId',
  })
  declare lot: BelongsTo<typeof StockLot>

  /**
   * 🏷️ Domain Computed Getters
   */
  get statusMeta() {
    return getStockTransferStatusMeta(this.status)
  }

  get isDone(): boolean {
    return this.status === 'done'
  }

  get isReady(): boolean {
    return this.status === 'ready'
  }
}

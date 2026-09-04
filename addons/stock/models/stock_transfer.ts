import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import StockLocation from './stock_location.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import StockLot from './stock_lot.ts'
import StockPickingBatch from './stock_picking_batch.ts'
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

  @column({ columnName: 'backorder_id' })
  declare backorderId: number | null

  @column({ columnName: 'step_type' })
  declare stepType: 'direct' | 'pick' | 'ship'

  @column({ columnName: 'parent_transfer_id' })
  declare parentTransferId: number | null

  @column({ columnName: 'next_transfer_id' })
  declare nextTransferId: number | null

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

  @column({ columnName: 'batch_id' })
  declare batchId: number | null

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

  @belongsTo(() => StockTransfer, {
    foreignKey: 'backorderId',
  })
  declare backorder: BelongsTo<typeof StockTransfer>

  @belongsTo(() => StockTransfer, {
    foreignKey: 'parentTransferId',
  })
  declare parentTransfer: BelongsTo<typeof StockTransfer>

  @belongsTo(() => StockTransfer, {
    foreignKey: 'nextTransferId',
  })
  declare nextTransfer: BelongsTo<typeof StockTransfer>

  @belongsTo(() => StockPickingBatch, {
    foreignKey: 'batchId',
  })
  declare batch: BelongsTo<typeof StockPickingBatch>

  @hasMany(() => StockTransfer, {
    foreignKey: 'backorderId',
  })
  declare backorders: HasMany<typeof StockTransfer>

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

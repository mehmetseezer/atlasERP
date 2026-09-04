import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import StockLocation from './stock_location.ts'
import StockTransfer from './stock_transfer.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export type BatchPickingState = 'draft' | 'in_progress' | 'done' | 'cancelled'

export default class StockPickingBatch extends BaseModel {
  static table = 'stock_picking_batches'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column({ columnName: 'warehouse_id' })
  declare warehouseId: number | null

  @column({ columnName: 'user_id' })
  declare userId: number | null

  @column({ columnName: 'picking_type' })
  declare pickingType: 'delivery' | 'receipt' | 'internal'

  @column()
  declare state: BatchPickingState

  @column.date({ columnName: 'scheduled_date' })
  declare scheduledDate: DateTime | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => StockLocation, {
    foreignKey: 'warehouseId',
  })
  declare warehouse: BelongsTo<typeof StockLocation>

  @hasMany(() => StockTransfer, {
    foreignKey: 'batchId',
  })
  declare transfers: HasMany<typeof StockTransfer>
}

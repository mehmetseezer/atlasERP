import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import StockMove from './stock_move.ts'
import StockQuant from './stock_quant.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export type ReservationStatus = 'active' | 'released' | 'consumed' | 'cancelled'

/**
 * 🔒 StockReservation — Explicit Allocation Record
 * Records exact allocation linking a StockMove to a specific StockQuant.
 * Invariant: StockQuant.reserved_quantity ≡ SUM(StockReservation.quantity WHERE status = 'active')
 */
export default class StockReservation extends BaseModel {
  static table = 'stock_reservations'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'stock_move_id' })
  declare stockMoveId: number

  @column({ columnName: 'stock_quant_id' })
  declare stockQuantId: number

  @column()
  declare quantity: number

  @column()
  declare status: ReservationStatus

  @column.dateTime({ columnName: 'released_at', consume: (v) => safeDateTime(v) })
  declare releasedAt: DateTime | null

  @column.dateTime({ columnName: 'consumed_at', consume: (v) => safeDateTime(v) })
  declare consumedAt: DateTime | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => StockMove, { foreignKey: 'stockMoveId' })
  declare stockMove: BelongsTo<typeof StockMove>

  @belongsTo(() => StockQuant, { foreignKey: 'stockQuantId' })
  declare stockQuant: BelongsTo<typeof StockQuant>
}

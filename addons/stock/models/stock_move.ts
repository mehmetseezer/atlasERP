import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import type { StockMoveStatus } from '../constants.ts'
import StockLocation from './stock_location.ts'

export default class StockMove extends BaseModel {
  static table = 'stock_moves'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare reference: string

  @column()
  declare productId: number

  @column()
  declare productName: string

  @column()
  declare sourceLocationId: number

  @column()
  declare destinationLocationId: number

  @column()
  declare quantity: number

  @column()
  declare status: StockMoveStatus

  @column({ columnName: 'lot_id' })
  declare lotId: number | null

  @column({ columnName: 'lot_name' })
  declare lotName: string | null

  @column.dateTime({ consume: (v) => safeDateTime(v) })
  declare scheduledDate: DateTime

  @column.dateTime({ consume: (v) => safeDateTime(v) })
  declare doneDate: DateTime | null

  @belongsTo(() => StockLocation, { foreignKey: 'sourceLocationId' })
  declare sourceLocation: BelongsTo<typeof StockLocation>

  @belongsTo(() => StockLocation, { foreignKey: 'destinationLocationId' })
  declare destinationLocation: BelongsTo<typeof StockLocation>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime
}

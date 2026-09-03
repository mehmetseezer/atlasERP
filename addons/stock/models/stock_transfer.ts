import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import StockLocation from './stock_location.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import StockLot from './stock_lot.ts'

export default class StockTransfer extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare reference: string // 'TRF-2026-0001'

  @column()
  declare sourceLocationId: number

  @column()
  declare destLocationId: number

  @column()
  declare productId: number

  @column()
  declare quantity: number

  @column()
  declare status: 'ready' | 'done' | 'cancelled'

  @column()
  declare scheduledDate: string

  @column()
  declare doneDate: string | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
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
}

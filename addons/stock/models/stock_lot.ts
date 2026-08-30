import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductTemplate from '../../product/models/product_template.ts'

export default class StockLot extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare productId: number

  @column.date()
  declare expirationDate: DateTime | null

  @column.date()
  declare alertDate: DateTime | null

  @column()
  declare onHand: number

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, {
    foreignKey: 'productId',
  })
  declare product: BelongsTo<typeof ProductTemplate>
}

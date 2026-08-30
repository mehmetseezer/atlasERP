import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import PosOrder from './pos_order.ts'
import ProductTemplate from '../../product/models/product_template.ts'

export default class PosOrderLine extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare orderId: number

  @column()
  declare productId: number | null

  @column()
  declare productName: string

  @column()
  declare qty: number

  @column()
  declare unitPrice: number

  @column()
  declare taxRate: number

  @column()
  declare taxAmount: number

  @column()
  declare subtotal: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => PosOrder, {
    foreignKey: 'orderId',
  })
  declare order: BelongsTo<typeof PosOrder>

  @belongsTo(() => ProductTemplate, {
    foreignKey: 'productId',
  })
  declare product: BelongsTo<typeof ProductTemplate>
}

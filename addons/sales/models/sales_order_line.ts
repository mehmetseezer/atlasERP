import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import ProductTemplate from '../../product/models/product_template.ts'

export default class SalesOrderLine extends BaseModel {
  static table = 'sales_order_lines'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare salesOrderId: number

  @column()
  declare productId: number

  @column()
  declare productName: string

  @column()
  declare qty: number

  @column()
  declare unitPrice: number

  @column()
  declare subtotal: number

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}

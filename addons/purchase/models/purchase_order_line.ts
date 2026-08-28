import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import PurchaseOrder from './purchase_order.ts'
import ProductTemplate from '../../product/models/product_template.ts'

export default class PurchaseOrderLine extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare purchaseOrderId: number

  @belongsTo(() => PurchaseOrder, { foreignKey: 'purchaseOrderId' })
  declare order: BelongsTo<typeof PurchaseOrder>

  @column()
  declare productId: number

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @column()
  declare productName: string

  @column()
  declare qty: number

  @column()
  declare unitPrice: number

  @column()
  declare subtotal: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}

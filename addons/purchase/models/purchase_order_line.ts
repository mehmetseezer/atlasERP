import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import PurchaseOrder from './purchase_order.ts'
import ProductTemplate from '../../product/models/product_template.ts'

export default class PurchaseOrderLine extends BaseModel {
  static table = 'purchase_order_lines'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'purchase_order_id' })
  declare purchaseOrderId: number

  @belongsTo(() => PurchaseOrder, { foreignKey: 'purchaseOrderId' })
  declare order: BelongsTo<typeof PurchaseOrder>

  @column({ columnName: 'product_id' })
  declare productId: number

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @column({ columnName: 'product_name' })
  declare productName: string

  @column()
  declare qty: number

  @column({ columnName: 'unit_price' })
  declare unitPrice: number

  @column()
  declare subtotal: number

  @column({ columnName: 'qty_received' })
  declare qtyReceived: number

  @column({ columnName: 'qty_billed' })
  declare qtyBilled: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  /**
   * 🏷️ Domain Computed Getters
   */
  get formattedUnitPrice(): string {
    const price = Number(this.unitPrice) || 0
    return price.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }

  get formattedSubtotal(): string {
    const total = Number(this.subtotal) || 0
    return total.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }
}

import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductTemplate from '../../product/models/product_template.ts'

export default class SalesOrderLine extends BaseModel {
  static table = 'sales_order_lines'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'sales_order_id' })
  declare salesOrderId: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'product_name' })
  declare productName: string

  @column()
  declare qty: number

  @column({ columnName: 'qty_delivered' })
  declare qtyDelivered: number

  @column({ columnName: 'qty_invoiced' })
  declare qtyInvoiced: number

  @column({ columnName: 'invoice_status' })
  declare invoiceStatus: 'to_invoice' | 'invoiced' | 'no'

  @column({ columnName: 'unit_price' })
  declare unitPrice: number

  @column()
  declare subtotal: number

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime

  /**
   * 🏷️ Domain Computed Getters
   */
  get toInvoiceQty(): number {
    return Math.max(0, Number(this.qtyDelivered || this.qty) - Number(this.qtyInvoiced || 0))
  }

  get formattedUnitPrice(): string {
    const price = Number(this.unitPrice) || 0
    return price.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }

  get formattedSubtotal(): string {
    const total = Number(this.subtotal) || 0
    return total.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }
}

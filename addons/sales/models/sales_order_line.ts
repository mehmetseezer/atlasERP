import { BaseModel, column, belongsTo, beforeSave } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import Uom from '../../product/models/uom.ts'
import AccountTax from '../../base/models/tax.ts'
import type SalesOrder from './sales_order.ts'

export default class SalesOrderLine extends BaseModel {
  static table = 'sales_order_lines'

  @beforeSave()
  static async syncLegacyColumns(line: SalesOrderLine) {
    if (line.orderId && !line.salesOrderId) {
      line.salesOrderId = line.orderId
    } else if (line.salesOrderId && !line.orderId) {
      line.orderId = line.salesOrderId
    }
    if (line.quantity && !line.qty) {
      line.qty = line.quantity
    } else if (line.qty && !line.quantity) {
      line.quantity = line.qty
    }
    if (line.priceSubtotal !== undefined && line.subtotal === undefined) {
      line.subtotal = line.priceSubtotal
    } else if (line.subtotal !== undefined && line.priceSubtotal === undefined) {
      line.priceSubtotal = line.subtotal
    }
    if (line.name && !line.productName) {
      line.productName = line.name
    } else if (line.productName && !line.name) {
      line.name = line.productName
    }
  }

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'order_id' })
  declare orderId: number

  @column({ columnName: 'sales_order_id' })
  declare salesOrderId: number

  @column()
  declare sequence: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'product_code' })
  declare productCode: string

  @column()
  declare name: string

  @column({ columnName: 'product_name' })
  declare productName: string

  @column()
  declare quantity: number

  @column()
  declare qty: number

  @column({ columnName: 'qty_delivered' })
  declare qtyDelivered: number

  @column({ columnName: 'qty_invoiced' })
  declare qtyInvoiced: number

  @column({ columnName: 'invoice_status' })
  declare invoiceStatus: 'to_invoice' | 'invoiced' | 'no'

  @column({ columnName: 'uom_id' })
  declare uomId: number | null

  @column({ columnName: 'uom_name' })
  declare uomName: string

  @column({ columnName: 'unit_price' })
  declare unitPrice: number

  @column({ columnName: 'discount_type' })
  declare discountType: 'percentage'

  @column({ columnName: 'discount_value' })
  declare discountValue: number

  @column({ columnName: 'tax_id' })
  declare taxId: number | null

  @column({ columnName: 'tax_name' })
  declare taxName: string | null

  @column({ columnName: 'tax_rate' })
  declare taxRate: number

  @column({ columnName: 'price_subtotal' })
  declare priceSubtotal: number

  @column()
  declare subtotal: number

  @column({ columnName: 'price_tax' })
  declare priceTax: number

  @column({ columnName: 'price_total' })
  declare priceTotal: number

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => Uom, { foreignKey: 'uomId' })
  declare uom: BelongsTo<typeof Uom>

  @belongsTo(() => AccountTax, { foreignKey: 'taxId' })
  declare tax: BelongsTo<typeof AccountTax>

  @belongsTo('SalesOrder' as any, { foreignKey: 'orderId' })
  declare order: BelongsTo<typeof SalesOrder>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  /**
   * 🏷️ Domain Computed Getters
   */
  get toInvoiceQty(): number {
    const effectiveQty = Number(this.qtyDelivered || this.quantity || this.qty || 0)
    return Math.max(0, effectiveQty - Number(this.qtyInvoiced || 0))
  }

  get formattedUnitPrice(): string {
    const price = Number(this.unitPrice) || 0
    return price.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }

  get formattedSubtotal(): string {
    const total = Number(this.priceSubtotal ?? this.subtotal ?? 0)
    return total.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }
}

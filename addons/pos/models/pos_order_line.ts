import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import PosOrder from './pos_order.ts'
import ProductTemplate from '../../product/models/product_template.ts'

export default class PosOrderLine extends BaseModel {
  static table = 'pos_order_lines'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'order_id' })
  declare orderId: number

  @column({ columnName: 'product_id' })
  declare productId: number | null

  @column({ columnName: 'product_name' })
  declare productName: string

  @column()
  declare qty: number

  @column({ columnName: 'unit_price' })
  declare unitPrice: number

  @column({ columnName: 'tax_rate' })
  declare taxRate: number

  @column({ columnName: 'tax_amount' })
  declare taxAmount: number

  @column()
  declare subtotal: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => PosOrder, {
    foreignKey: 'orderId',
  })
  declare order: BelongsTo<typeof PosOrder>

  @belongsTo(() => ProductTemplate, {
    foreignKey: 'productId',
  })
  declare product: BelongsTo<typeof ProductTemplate>

  /**
   * 💰 Formatlanmış Ara Toplam
   */
  get formattedSubtotal(): string {
    return `₺${Number(this.subtotal || 0).toLocaleString('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
  }
}

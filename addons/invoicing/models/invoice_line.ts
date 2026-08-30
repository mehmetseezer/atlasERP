import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Invoice from './invoice.ts'
import ProductTemplate from '../../product/models/product_template.ts'

export default class InvoiceLine extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'invoice_id' })
  declare invoiceId: number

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

  @belongsTo(() => Invoice, { foreignKey: 'invoiceId' })
  declare invoice: BelongsTo<typeof Invoice>

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>
}

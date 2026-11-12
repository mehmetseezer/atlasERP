import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import Uom from '../../product/models/uom.ts'
import AccountTax from '../../base/models/tax.ts'
import Quotation from './quotation.ts'

export default class QuotationLine extends BaseModel {
  static table = 'quotation_lines'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'quotation_id' })
  declare quotationId: number

  @column()
  declare sequence: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'product_code' })
  declare productCode: string

  @column()
  declare name: string

  @column()
  declare quantity: number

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

  @column({ columnName: 'price_tax' })
  declare priceTax: number

  @column({ columnName: 'price_total' })
  declare priceTotal: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Quotation, { foreignKey: 'quotationId' })
  declare quotation: BelongsTo<typeof Quotation>

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => Uom, { foreignKey: 'uomId' })
  declare uom: BelongsTo<typeof Uom>

  @belongsTo(() => AccountTax, { foreignKey: 'taxId' })
  declare tax: BelongsTo<typeof AccountTax>
}

import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductTemplate from './product_template.ts'

export default class ProductBarcode extends BaseModel {
  static table = 'product_barcodes'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column()
  declare barcode: string

  @column({ columnName: 'barcode_type' })
  declare barcodeType: string

  @column({ columnName: 'uom_label' })
  declare uomLabel: string

  @column({ columnName: 'packaging_qty' })
  declare packagingQty: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>
}

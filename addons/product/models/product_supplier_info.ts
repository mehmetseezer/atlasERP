import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductTemplate from './product_template.ts'
import Contact from '../../contacts/models/contact.ts'

export default class ProductSupplierInfo extends BaseModel {
  static table = 'product_supplier_infos'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'supplier_id' })
  declare supplierId: number | null

  @column({ columnName: 'supplier_name' })
  declare supplierName: string

  @column({ columnName: 'supplier_product_code' })
  declare supplierProductCode: string | null

  @column({ columnName: 'min_qty' })
  declare minQty: number

  @column()
  declare price: number

  @column({ columnName: 'currency_code' })
  declare currencyCode: string

  @column({ columnName: 'lead_time_days' })
  declare leadTimeDays: number

  @column({ columnName: 'is_preferred', consume: (v) => Boolean(v) })
  declare isPreferred: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => Contact, { foreignKey: 'supplierId' })
  declare supplier: BelongsTo<typeof Contact>
}

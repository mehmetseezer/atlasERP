import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductTemplate from '../../product/models/product_template.ts'
import StockLocation from './stock_location.ts'
import Contact from '../../contacts/models/contact.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class StockOrderpoint extends BaseModel {
  static table = 'stock_orderpoints'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'location_id' })
  declare locationId: number | null

  @column({ columnName: 'min_qty' })
  declare minQty: number

  @column({ columnName: 'max_qty' })
  declare maxQty: number

  @column({ columnName: 'qty_multiple' })
  declare qtyMultiple: number

  @column({ columnName: 'lead_days' })
  declare leadDays: number

  @column({ columnName: 'auto_trigger' })
  declare autoTrigger: boolean

  @column({ columnName: 'supplier_id' })
  declare supplierId: number | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, {
    foreignKey: 'productId',
  })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => StockLocation, {
    foreignKey: 'locationId',
  })
  declare location: BelongsTo<typeof StockLocation>

  @belongsTo(() => Contact, {
    foreignKey: 'supplierId',
  })
  declare supplier: BelongsTo<typeof Contact>
}

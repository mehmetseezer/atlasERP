import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductTemplate from '../../product/models/product_template.ts'
import StockLocation from './stock_location.ts'
import Contact from '../../contacts/models/contact.ts'

export default class StockOrderpoint extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare productId: number

  @column()
  declare locationId: number | null

  @column()
  declare minQty: number

  @column()
  declare maxQty: number

  @column()
  declare qtyMultiple: number

  @column()
  declare leadDays: number

  @column()
  declare autoTrigger: boolean

  @column()
  declare supplierId: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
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

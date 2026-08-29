import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import type { ProductType, ProductStatus } from '../constants.ts'
import ProductCategory from './product_category.ts'

export default class ProductTemplate extends BaseModel {
  static table = 'product_templates'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare internalRef: string | null

  @column()
  declare description: string | null

  @column()
  declare price: number

  @column()
  declare cost: number

  @column()
  declare categoryId: number | null

  @column()
  declare status: ProductStatus

  @column()
  declare barcode: string | null

  @column()
  declare canBeSold: boolean

  @column()
  declare canBePurchased: boolean

  @column()
  declare type: ProductType

  @belongsTo(() => ProductCategory, { foreignKey: 'categoryId' })
  declare category: BelongsTo<typeof ProductCategory>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime
}

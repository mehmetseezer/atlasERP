import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductCategory from './product_category.ts'
import Uom from './uom.ts'

/**
 * Dynamics 365 SCM / SAP Material Type Template
 * Pre-configures defaults for fast, error-free product creation.
 */
export default class ProductItemTemplate extends BaseModel {
  static table = 'product_item_templates'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare code: string | null

  @column()
  declare description: string | null

  @column({ columnName: 'default_type' })
  declare defaultType: string

  @column({ columnName: 'default_category_id' })
  declare defaultCategoryId: number | null

  @column({ columnName: 'default_uom_id' })
  declare defaultUomId: number | null

  @column({ columnName: 'default_tax_rate' })
  declare defaultTaxRate: number

  @column({ columnName: 'default_costing_method' })
  declare defaultCostingMethod: string

  @column({ columnName: 'default_tracking_type' })
  declare defaultTrackingType: string

  @column({ columnName: 'default_lifecycle_stage' })
  declare defaultLifecycleStage: string

  @column({ columnName: 'default_warranty_months' })
  declare defaultWarrantyMonths: number

  @column({ columnName: 'default_can_be_sold', consume: (v) => Boolean(v) })
  declare defaultCanBeSold: boolean

  @column({ columnName: 'default_can_be_purchased', consume: (v) => Boolean(v) })
  declare defaultCanBePurchased: boolean

  @column({ columnName: 'is_active', consume: (v) => v !== 0 && v !== false })
  declare isActive: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductCategory, { foreignKey: 'defaultCategoryId' })
  declare defaultCategory: BelongsTo<typeof ProductCategory>

  @belongsTo(() => Uom, { foreignKey: 'defaultUomId' })
  declare defaultUom: BelongsTo<typeof Uom>
}

import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductTemplate from './product_template.ts'
import Company from '../../base/models/company.ts'

/**
 * SAP Organizational Level / Dynamics 365 Released Product
 * Enables a Holding to maintain one Global Product Master while subsidiaries
 * control their own local SKU, pricing, costing, tax, and activation state.
 */
export default class ProductCompanyRelease extends BaseModel {
  static table = 'product_company_releases'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'company_sku' })
  declare companySku: string | null

  @column({ columnName: 'sales_price' })
  declare salesPrice: number | null

  @column({ columnName: 'cost_price' })
  declare costPrice: number | null

  @column({ columnName: 'tax_rate' })
  declare taxRate: number | null

  @column({ columnName: 'costing_method' })
  declare costingMethod: string | null

  @column({ columnName: 'can_be_sold', consume: (v) => Boolean(v) })
  declare canBeSold: boolean

  @column({ columnName: 'can_be_purchased', consume: (v) => Boolean(v) })
  declare canBePurchased: boolean

  @column({ columnName: 'is_active', consume: (v) => v !== 0 && v !== false })
  declare isActive: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => Company, { foreignKey: 'companyId' })
  declare company: BelongsTo<typeof Company>
}

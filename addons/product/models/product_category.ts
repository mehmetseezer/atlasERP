import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductTemplate from './product_template.ts'

export default class ProductCategory extends BaseModel {
  static table = 'product_categories'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare code: string | null

  @column()
  declare description: string | null

  @column({ columnName: 'parent_id' })
  declare parentId: number | null

  @column()
  declare sequence: number

  @column({ columnName: 'is_active', consume: (v) => v !== 0 && v !== false })
  declare isActive: boolean

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @belongsTo(() => ProductCategory, { foreignKey: 'parentId' })
  declare parent: BelongsTo<typeof ProductCategory>

  @hasMany(() => ProductCategory, { foreignKey: 'parentId' })
  declare children: HasMany<typeof ProductCategory>

  @hasMany(() => ProductTemplate, { foreignKey: 'categoryId' })
  declare products: HasMany<typeof ProductTemplate>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  get productCount(): number {
    return this.products?.length || Number((this as any).$extras?.products_count || 0)
  }
}

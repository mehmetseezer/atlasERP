import { BaseModel, column, belongsTo, hasMany, beforeSave } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Company from '../../base/models/company.ts'

export type StockLocationUsage =
  'internal' | 'customer' | 'supplier' | 'inventory_loss' | 'transit' | 'view'

export default class StockLocation extends BaseModel {
  static table = 'stock_locations'

  @beforeSave()
  static async syncLegacyColumns(loc: StockLocation) {
    if (!loc.code && loc.name) {
      loc.code = loc.name
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '_')
        .substring(0, 16)
    }
    if (loc.type && !loc.usage) {
      loc.usage = loc.type as any
    } else if (loc.usage && !loc.type) {
      loc.type = loc.usage as any
    }
  }

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare code: string | null

  @column({ columnName: 'complete_name' })
  declare completeName: string | null

  @column()
  declare usage: StockLocationUsage

  @column()
  declare type: string | null

  @column({ columnName: 'parent_id' })
  declare parentId: number | null

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @column()
  declare active: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Company, { foreignKey: 'companyId' })
  declare company: BelongsTo<typeof Company>

  @belongsTo(() => StockLocation, { foreignKey: 'parentId' })
  declare parent: BelongsTo<typeof StockLocation>

  @hasMany(() => StockLocation, { foreignKey: 'parentId' })
  declare children: HasMany<typeof StockLocation>

  get isInternal(): boolean {
    return this.usage === 'internal' || this.type === 'internal'
  }

  get isCustomer(): boolean {
    return this.usage === 'customer' || this.type === 'customer'
  }

  get isSupplier(): boolean {
    return this.usage === 'supplier' || this.type === 'supplier'
  }
}

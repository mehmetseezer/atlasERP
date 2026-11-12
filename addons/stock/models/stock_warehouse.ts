import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Company from '../../base/models/company.ts'
import StockLocation from './stock_location.ts'

export default class StockWarehouse extends BaseModel {
  static table = 'stock_warehouses'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare code: string

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'view_location_id' })
  declare viewLocationId: number | null

  @column({ columnName: 'lot_stock_id' })
  declare lotStockId: number | null

  @column({ columnName: 'is_active' })
  declare isActive: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Company, { foreignKey: 'companyId' })
  declare company: BelongsTo<typeof Company>

  @belongsTo(() => StockLocation, { foreignKey: 'viewLocationId' })
  declare viewLocation: BelongsTo<typeof StockLocation>

  @belongsTo(() => StockLocation, { foreignKey: 'lotStockId' })
  declare lotStockLocation: BelongsTo<typeof StockLocation>
}

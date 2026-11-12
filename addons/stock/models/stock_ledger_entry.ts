import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Company from '../../base/models/company.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import StockLocation from './stock_location.ts'
import StockLot from './stock_lot.ts'
import StockMoveLine from './stock_move_line.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

/**
 * 📜 StockLedgerEntry — Immutable Physical Ground Truth (Double-Entry Ledger)
 * Every inventory movement creates signed quantity_delta entries (e.g., -10 at source, +10 at destination).
 * Ground-truth invariant: StockQuant(company, product, location, lot).quantity ≡ SUM(quantity_delta)
 */
export default class StockLedgerEntry extends BaseModel {
  static table = 'stock_ledger_entries'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'location_id' })
  declare locationId: number

  @column({ columnName: 'lot_id' })
  declare lotId: number | null

  @column({ columnName: 'quantity_delta' })
  declare quantityDelta: number

  @column({ columnName: 'move_line_id' })
  declare moveLineId: number | null

  @column()
  declare reference: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @belongsTo(() => Company, { foreignKey: 'companyId' })
  declare company: BelongsTo<typeof Company>

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => StockLocation, { foreignKey: 'locationId' })
  declare location: BelongsTo<typeof StockLocation>

  @belongsTo(() => StockLot, { foreignKey: 'lotId' })
  declare lot: BelongsTo<typeof StockLot>

  @belongsTo(() => StockMoveLine, { foreignKey: 'moveLineId' })
  declare moveLine: BelongsTo<typeof StockMoveLine>
}

import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import StockLocation from './stock_location.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import StockLot from './stock_lot.ts'
import Company from '../../base/models/company.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

/**
 * 📦 StockQuant — Materialized Stock Projection (Odoo stock.quant Standard)
 * Represents current physical balance and reserved quantity for a specific (company, product, location, lot).
 * Ground-truth invariant: quantity ≡ SUM(StockLedgerEntry.quantity_delta)
 */
export default class StockQuant extends BaseModel {
  static table = 'stock_quants'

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

  @column()
  declare quantity: number

  @column({ columnName: 'reserved_quantity' })
  declare reservedQuantity: number

  @column()
  declare version: number

  @column.dateTime({ columnName: 'in_date', consume: (v) => safeDateTime(v) })
  declare inDate: DateTime | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Company, { foreignKey: 'companyId' })
  declare company: BelongsTo<typeof Company>

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => StockLocation, { foreignKey: 'locationId' })
  declare location: BelongsTo<typeof StockLocation>

  @belongsTo(() => StockLot, { foreignKey: 'lotId' })
  declare lot: BelongsTo<typeof StockLot>

  /**
   * 🏷️ Domain Computed Getters
   */
  get availableQuantity(): number {
    return Math.max(0, Number(this.quantity) - Number(this.reservedQuantity))
  }
}

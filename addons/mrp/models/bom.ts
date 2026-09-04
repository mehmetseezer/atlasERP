import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import BomLine from './bom_line.ts'
import BomOperation from './bom_operation.ts'
import ManufacturingOrder from './manufacturing_order.ts'

export default class Bom extends BaseModel {
  static table = 'boms'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // BOM-001

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'product_qty' })
  declare productQty: number

  @column()
  declare name: string

  @column()
  declare type: 'normal' | 'kit' | 'phantom'

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @hasMany(() => BomLine, { foreignKey: 'bomId' })
  declare lines: HasMany<typeof BomLine>

  @hasMany(() => BomOperation, { foreignKey: 'bomId' })
  declare operations: HasMany<typeof BomOperation>

  @hasMany(() => ManufacturingOrder, { foreignKey: 'bomId' })
  declare orders: HasMany<typeof ManufacturingOrder>

  /**
   * 🧮 Toplam operasyon süresi (dakika)
   */
  get totalDurationMinutes(): number {
    if (!this.operations) return 0
    return this.operations.reduce((acc, op) => acc + (Number(op.durationMinutes) || 0), 0)
  }

  /**
   * 📦 Bileşen kalem sayısı
   */
  get lineCount(): number {
    return this.lines?.length || 0
  }
}

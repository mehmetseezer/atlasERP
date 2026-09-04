import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ManufacturingOrder from './manufacturing_order.ts'
import ProductTemplate from '../../product/models/product_template.ts'

export default class ManufacturingOrderLine extends BaseModel {
  static table = 'manufacturing_order_lines'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'mo_id' })
  declare moId: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'product_name' })
  declare productName: string

  @column({ columnName: 'planned_qty' })
  declare plannedQty: number

  @column({ columnName: 'consumed_qty' })
  declare consumedQty: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ManufacturingOrder, { foreignKey: 'moId' })
  declare order: BelongsTo<typeof ManufacturingOrder>

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  /**
   * 📊 Sarfiyat tamamlandı mı?
   */
  get isFullyConsumed(): boolean {
    return Number(this.consumedQty) >= Number(this.plannedQty) && Number(this.plannedQty) > 0
  }

  /**
   * 📈 Sarfiyat Gerçekleşme Yüzdesi
   */
  get consumptionPercentage(): number {
    const planned = Number(this.plannedQty) || 0
    if (planned <= 0) return 0
    const consumed = Number(this.consumedQty) || 0
    return Math.min(100, Math.round((consumed / planned) * 100))
  }
}

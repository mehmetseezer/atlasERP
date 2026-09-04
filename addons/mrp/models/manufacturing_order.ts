import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type ManufacturingOrderStatus,
  getManufacturingOrderStatusMeta,
  MANUFACTURING_ORDER_STATUS_DEFINITIONS,
} from '../constants.ts'
import Bom from './bom.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import ManufacturingOrderLine from './manufacturing_order_line.ts'
import ManufacturingOrderOperation from './manufacturing_order_operation.ts'

export default class ManufacturingOrder extends BaseModel {
  static table = 'manufacturing_orders'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare ref: string // MO-2026-0001

  @column({ columnName: 'bom_id' })
  declare bomId: number | null

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'product_qty' })
  declare productQty: number

  @column({ columnName: 'order_date' })
  declare orderDate: string

  @column()
  declare status: ManufacturingOrderStatus

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Bom, { foreignKey: 'bomId' })
  declare bom: BelongsTo<typeof Bom>

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @hasMany(() => ManufacturingOrderLine, { foreignKey: 'moId' })
  declare lines: HasMany<typeof ManufacturingOrderLine>

  @hasMany(() => ManufacturingOrderOperation, { foreignKey: 'moId' })
  declare operations: HasMany<typeof ManufacturingOrderOperation>

  /**
   * 🏷️ Statü Meta Bilgisi (SSOT)
   */
  get statusMeta() {
    return getManufacturingOrderStatusMeta(this.status)
  }

  /**
   * 🔒 Emir kapalı / kilitli mi?
   */
  get isClosed(): boolean {
    return this.status === 'done' || this.status === 'cancelled'
  }

  /**
   * ✅ Üretim onaylanabilir mi?
   */
  get canConfirm(): boolean {
    return this.status === 'draft' || this.status === 'waiting_materials'
  }

  /**
   * ⚙️ Üretime başlanabilir / tamamlanabilir mi?
   */
  get canProduce(): boolean {
    return this.status === 'confirmed' || this.status === 'in_progress'
  }

  /**
   * ❌ İptal edilebilir mi?
   */
  get canCancel(): boolean {
    return this.status !== 'done' && this.status !== 'cancelled'
  }
}

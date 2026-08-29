import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import type { ManufacturingOrderStatus } from '../constants.ts'
import Bom from './bom.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import ManufacturingOrderLine from './manufacturing_order_line.ts'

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
}

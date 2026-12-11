import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import PurchaseRequisition from './purchase_requisition.ts'

export default class PurchaseRequisitionLine extends BaseModel {
  static table = 'purchase_requisition_lines'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'requisition_id' })
  declare requisitionId: number

  @column({ columnName: 'product_id' })
  declare productId: number | null

  @column({ columnName: 'product_name' })
  declare productName: string

  @column()
  declare qty: number

  @column({ columnName: 'estimated_unit_price' })
  declare estimatedUnitPrice: number

  @column()
  declare subtotal: number

  @column()
  declare notes: string | null

  @belongsTo(() => PurchaseRequisition, { foreignKey: 'requisitionId' })
  declare requisition: BelongsTo<typeof PurchaseRequisition>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

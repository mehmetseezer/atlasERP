import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import PurchaseRequisitionLine from './purchase_requisition_line.ts'

export default class PurchaseRequisition extends BaseModel {
  static table = 'purchase_requisitions'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare ref: string

  @column()
  declare title: string

  @column()
  declare department: string | null

  @column({ columnName: 'requester_name' })
  declare requesterName: string | null

  @column({ columnName: 'needed_by_date' })
  declare neededByDate: string | null

  @column()
  declare priority: 'low' | 'normal' | 'high' | 'urgent'

  @column()
  declare status: 'draft' | 'submitted' | 'approved' | 'converted' | 'rejected'

  @column({ columnName: 'estimated_total' })
  declare estimatedTotal: number

  @column({ columnName: 'converted_po_id' })
  declare convertedPoId: number | null

  @column()
  declare notes: string | null

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @hasMany(() => PurchaseRequisitionLine, { foreignKey: 'requisitionId' })
  declare lines: HasMany<typeof PurchaseRequisitionLine>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

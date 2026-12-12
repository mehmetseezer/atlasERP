import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HelpdeskTicket from './helpdesk_ticket.ts'

export type CsmCaseTaskStatus = 'open' | 'in_progress' | 'waiting' | 'completed' | 'cancelled'

export default class CsmCaseTask extends BaseModel {
  static table = 'csm_case_tasks'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'work_item_id' })
  declare workItemId: number

  @column()
  declare code: string

  @column()
  declare title: string

  @column()
  declare description: string | null

  @column({ columnName: 'assigned_to' })
  declare assignedTo: string | null

  @column()
  declare department: string | null

  @column()
  declare priority: string

  @column()
  declare status: CsmCaseTaskStatus

  @column({ columnName: 'due_date' })
  declare dueDate: string | null

  @column.dateTime({ columnName: 'completed_at', consume: (v) => safeDateTime(v) })
  declare completedAt: DateTime | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HelpdeskTicket, { foreignKey: 'workItemId' })
  declare workItem: BelongsTo<typeof HelpdeskTicket>
}

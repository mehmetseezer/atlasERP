import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import { type CrmActivityType, getCrmActivityTypeMeta } from '../constants.ts'
import CrmLead from './crm_lead.ts'

export default class CrmActivity extends BaseModel {
  static table = 'crm_activities'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'lead_id' })
  declare leadId: number

  @column()
  declare type: CrmActivityType

  @column()
  declare title: string

  @column()
  declare description: string | null

  @column({ columnName: 'due_date' })
  declare dueDate: string | null

  @column({ columnName: 'is_completed' })
  declare isCompleted: boolean

  @column.dateTime({ columnName: 'completed_at', consume: (v) => safeDateTime(v) })
  declare completedAt: DateTime | null

  @column({ columnName: 'user_id' })
  declare userId: number | null

  @column({ columnName: 'created_by_name' })
  declare createdByName: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => CrmLead, { foreignKey: 'leadId' })
  declare lead: BelongsTo<typeof CrmLead>

  get typeMeta() {
    return getCrmActivityTypeMeta(this.type)
  }

  get isOverdue(): boolean {
    if (this.isCompleted || !this.dueDate) return false
    const today = new Date().toISOString().split('T')[0]
    return this.dueDate < today
  }
}

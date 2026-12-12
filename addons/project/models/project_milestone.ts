import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Project from './project.ts'

export type MilestoneStatus = 'planned' | 'in_progress' | 'ready_to_bill' | 'billed'

export const MILESTONE_STATUS_META: Record<MilestoneStatus, { label: string; badgeColor: string }> =
  {
    planned: { label: 'Planlandı', badgeColor: 'neutral' },
    in_progress: { label: 'Devam Ediyor', badgeColor: 'blue' },
    ready_to_bill: { label: 'Hak Edişe Hazır', badgeColor: 'amber' },
    billed: { label: 'Faturalandı', badgeColor: 'emerald' },
  }

export default class ProjectMilestone extends BaseModel {
  static table = 'project_milestones'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'project_id' })
  declare projectId: number

  @column()
  declare code: string

  @column()
  declare title: string

  @column({ columnName: 'due_date' })
  declare dueDate: string

  @column({ columnName: 'completed_date' })
  declare completedDate: string | null

  @column({ columnName: 'billing_amount' })
  declare billingAmount: number

  @column({ columnName: 'is_billable' })
  declare isBillable: boolean

  @column()
  declare status: MilestoneStatus

  @column({ columnName: 'approved_by' })
  declare approvedBy: string | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Project, { foreignKey: 'projectId' })
  declare project: BelongsTo<typeof Project>

  get statusMeta() {
    return MILESTONE_STATUS_META[this.status] || MILESTONE_STATUS_META.planned
  }
}

import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import { type TaskStage, getTaskStageMeta, getPriorityMeta } from '../constants.ts'
import Project from './project.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import ProjectTimesheet from './project_timesheet.ts'

export default class ProjectTask extends BaseModel {
  public static table = 'project_tasks'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'project_id' })
  declare projectId: number

  @column()
  declare title: string

  @column()
  declare description: string | null

  @column({ columnName: 'assigned_to' })
  declare assignedTo: number | null

  @column()
  declare stage: TaskStage

  @column()
  declare priority: number // 1: Low, 2: Normal, 3: High, 4: Urgent

  @column({ columnName: 'estimated_hours' })
  declare estimatedHours: number

  @column({ columnName: 'spent_hours' })
  declare spentHours: number

  @column({ columnName: 'start_date' })
  declare startDate: string | null

  @column()
  declare deadline: string | null

  @column()
  declare progress: number

  @column({ columnName: 'depends_on_task_id' })
  declare dependsOnTaskId: number | null

  @column({ columnName: 'is_milestone' })
  declare isMilestone: boolean

  @column({ columnName: 'is_completed' })
  declare isCompleted: boolean

  @column({ columnName: 'parent_task_id' })
  declare parentTaskId: number | null

  @column({ columnName: 'wbs_code' })
  declare wbsCode: string | null

  @column({ columnName: 'role_name' })
  declare roleName: string | null

  @column({ columnName: 'billing_type' })
  declare billingType: 'chargeable' | 'non_chargeable' | 'complimentary'

  @column({ columnName: 'unit_cost' })
  declare unitCost: number

  @column({ columnName: 'unit_bill_rate' })
  declare unitBillRate: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Project, {
    foreignKey: 'projectId',
  })
  declare project: BelongsTo<typeof Project>

  @belongsTo(() => HrEmployee, {
    foreignKey: 'assignedTo',
  })
  declare assignee: BelongsTo<typeof HrEmployee>

  @belongsTo(() => ProjectTask, {
    foreignKey: 'dependsOnTaskId',
  })
  declare dependsOn: BelongsTo<typeof ProjectTask>

  @hasMany(() => ProjectTimesheet, {
    foreignKey: 'taskId',
  })
  declare timesheets: HasMany<typeof ProjectTimesheet>

  /**
   * 🏷️ Aşama Meta (SSOT)
   */
  get stageMeta() {
    return getTaskStageMeta(this.stage)
  }

  /**
   * ⚡ Öncelik Meta (SSOT)
   */
  get priorityMeta() {
    return getPriorityMeta(this.priority)
  }

  /**
   * ⏱️ Kalan Tahmini Süre (Saat)
   */
  get remainingHours(): number {
    const est = Number(this.estimatedHours || 0)
    const spent = Number(this.spentHours || 0)
    return Math.max(0, Number((est - spent).toFixed(2)))
  }

  /**
   * ⚠️ Görev gecikmiş mi?
   */
  get isOverdue(): boolean {
    if (this.isCompleted || this.stage === 'done' || !this.deadline) return false
    const today = new Date().toISOString().split('T')[0]
    return this.deadline < today
  }
}

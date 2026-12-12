import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Project from './project.ts'
import ProjectTask from './project_task.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'

export default class ProjectTimesheet extends BaseModel {
  public static table = 'project_timesheets'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'project_id' })
  declare projectId: number

  @column({ columnName: 'task_id' })
  declare taskId: number | null

  @column({ columnName: 'employee_id' })
  declare employeeId: number | null

  @column()
  declare date: string // YYYY-MM-DD

  @column()
  declare hours: number

  @column()
  declare description: string | null

  @column({ columnName: 'billing_type' })
  declare billingType: 'chargeable' | 'non_chargeable'

  @column({ columnName: 'approval_status' })
  declare approvalStatus: 'draft' | 'submitted' | 'approved' | 'rejected' | 'invoiced'

  @column({ columnName: 'cost_rate' })
  declare costRate: number

  @column({ columnName: 'bill_rate' })
  declare billRate: number

  @column({ columnName: 'approved_by' })
  declare approvedBy: string | null

  @column.dateTime({ columnName: 'approved_at', consume: (v) => safeDateTime(v) })
  declare approvedAt: DateTime | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Project, {
    foreignKey: 'projectId',
  })
  declare project: BelongsTo<typeof Project>

  @belongsTo(() => ProjectTask, {
    foreignKey: 'taskId',
  })
  declare task: BelongsTo<typeof ProjectTask>

  @belongsTo(() => HrEmployee, {
    foreignKey: 'employeeId',
  })
  declare employee: BelongsTo<typeof HrEmployee>

  /**
   * ⏱️ Formatlanmış Çalışma Süresi
   */
  get formattedHours(): string {
    return `${Number(this.hours || 0).toFixed(2)} Saat`
  }
}

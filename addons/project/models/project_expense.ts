import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Project from './project.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'

export type ProjectExpenseCategory =
  'travel' | 'lodging' | 'meals' | 'software' | 'materials' | 'other'
export type EntryApprovalStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'invoiced'

export const EXPENSE_CATEGORY_LABELS: Record<ProjectExpenseCategory, string> = {
  travel: 'Seyahat & Ulaşım',
  lodging: 'Konaklama',
  meals: 'Yemek & Ağırlama',
  software: 'Yazılım / Lisans',
  materials: 'Proje Malzemesi',
  other: 'Diğer',
}

export default class ProjectExpense extends BaseModel {
  static table = 'project_expenses'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string

  @column({ columnName: 'project_id' })
  declare projectId: number

  @column({ columnName: 'employee_id' })
  declare employeeId: number | null

  @column()
  declare category: ProjectExpenseCategory

  @column({ columnName: 'expense_date' })
  declare expenseDate: string

  @column()
  declare amount: number

  @column({ columnName: 'is_billable' })
  declare isBillable: boolean

  @column({ columnName: 'approval_status' })
  declare approvalStatus: EntryApprovalStatus

  @column()
  declare description: string

  @column({ columnName: 'approved_by' })
  declare approvedBy: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Project, { foreignKey: 'projectId' })
  declare project: BelongsTo<typeof Project>

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  get categoryLabel(): string {
    return EXPENSE_CATEGORY_LABELS[this.category] || this.category
  }
}

import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HrEmployee from './hr_employee.ts'

export default class HrChecklist extends BaseModel {
  static table = 'hr_checklists'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'employee_id' })
  declare employeeId: number

  @column()
  declare type: 'onboarding' | 'offboarding'

  @column()
  declare title: string

  @column({ columnName: 'is_completed', consume: (v) => Boolean(v) })
  declare isCompleted: boolean

  @column({ columnName: 'completed_at' })
  declare completedAt: string | null

  @column({ columnName: 'due_date' })
  declare dueDate: string | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>
}

import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HrEmployee from './hr_employee.ts'
import HrDepartment from './hr_department.ts'

export default class HrGoal extends BaseModel {
  static table = 'hr_goals'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare employeeId: number

  @column()
  declare departmentId: number | null

  @column()
  declare period: string

  @column()
  declare title: string

  @column()
  declare description: string | null

  @column()
  declare metricTarget: string | null

  @column()
  declare metricCurrent: string | null

  @column()
  declare progress: number

  @column()
  declare weight: number

  @column()
  declare status: 'draft' | 'in_progress' | 'achieved' | 'missed'

  @column()
  declare companyId: number | null

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  @belongsTo(() => HrDepartment, { foreignKey: 'departmentId' })
  declare department: BelongsTo<typeof HrDepartment>

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}

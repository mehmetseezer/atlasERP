import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HrEmployee from './hr_employee.ts'

export default class HrRequest extends BaseModel {
  static table = 'hr_requests'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare employeeId: number

  @column()
  declare requestType:
    | 'salary_letter'
    | 'employment_letter'
    | 'visa_letter'
    | 'leave_correction'
    | 'payroll_inquiry'
    | 'other'

  @column()
  declare subject: string

  @column()
  declare description: string | null

  @column()
  declare status: 'open' | 'in_progress' | 'resolved' | 'rejected'

  @column()
  declare resolutionNote: string | null

  @column()
  declare handledBy: string | null

  @column()
  declare companyId: number | null

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}

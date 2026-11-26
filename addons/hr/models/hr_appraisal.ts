import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HrEmployee from './hr_employee.ts'

export default class HrAppraisal extends BaseModel {
  static table = 'hr_appraisals'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'employee_id' })
  declare employeeId: number

  @column({ columnName: 'reviewer_id' })
  declare reviewerId: number | null

  @column()
  declare period: string

  @column()
  declare score: number

  @column({ columnName: 'goals_summary' })
  declare goalsSummary: string | null

  @column()
  declare strengths: string | null

  @column()
  declare improvements: string | null

  @column()
  declare status: 'draft' | 'completed' | 'acknowledged'

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  @belongsTo(() => HrEmployee, { foreignKey: 'reviewerId' })
  declare reviewer: BelongsTo<typeof HrEmployee>
}

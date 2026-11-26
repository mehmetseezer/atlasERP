import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HrEmployee from './hr_employee.ts'
import HrShift from './hr_shift.ts'

export default class HrShiftAssignment extends BaseModel {
  static table = 'hr_shift_assignments'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare employeeId: number

  @column()
  declare shiftId: number

  @column()
  declare startDate: string

  @column()
  declare endDate: string | null

  @column()
  declare notes: string | null

  @column()
  declare companyId: number | null

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  @belongsTo(() => HrShift, { foreignKey: 'shiftId' })
  declare shift: BelongsTo<typeof HrShift>

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}

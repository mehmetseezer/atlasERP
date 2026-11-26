import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HrEmployee from './hr_employee.ts'

export default class HrAttendance extends BaseModel {
  static table = 'hr_attendances'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'employee_id' })
  declare employeeId: number

  @column()
  declare date: string

  @column({ columnName: 'check_in' })
  declare checkIn: string

  @column({ columnName: 'check_out' })
  declare checkOut: string | null

  @column({ columnName: 'worked_hours' })
  declare workedHours: number

  @column({ columnName: 'overtime_hours' })
  declare overtimeHours: number

  @column()
  declare status: 'present' | 'late' | 'remote' | 'half_day'

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>
}

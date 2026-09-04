import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HrEmployee from './hr_employee.ts'

export default class HrLeaveAllocation extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'employee_id' })
  declare employeeId: number

  @column()
  declare year: number

  @column({ columnName: 'total_days' })
  declare totalDays: number

  @column({ columnName: 'used_days' })
  declare usedDays: number

  @column({ columnName: 'remaining_days' })
  declare remainingDays: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrEmployee, {
    foreignKey: 'employeeId',
  })
  declare employee: BelongsTo<typeof HrEmployee>
}

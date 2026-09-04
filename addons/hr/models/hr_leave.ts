import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import { type LeaveType, getLeaveTypeMeta } from '../constants.ts'
import HrEmployee from './hr_employee.ts'

export default class HrLeave extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'employee_id' })
  declare employeeId: number

  @column({ columnName: 'leave_type' })
  declare leaveType: LeaveType

  @column({ columnName: 'start_date' })
  declare startDate: string

  @column({ columnName: 'end_date' })
  declare endDate: string

  @column()
  declare days: number

  @column()
  declare status: 'draft' | 'approved' | 'rejected'

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  /**
   * 🏷️ İzin türü meta verisi
   */
  get leaveTypeMeta() {
    return getLeaveTypeMeta(this.leaveType)
  }
}

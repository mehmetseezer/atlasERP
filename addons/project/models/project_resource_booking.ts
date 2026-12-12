import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Project from './project.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'

export type ResourceBookingType = 'hard' | 'soft'
export type ResourceBookingStatus = 'proposed' | 'committed' | 'completed' | 'cancelled'

export default class ProjectResourceBooking extends BaseModel {
  static table = 'project_resource_bookings'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'project_id' })
  declare projectId: number

  @column({ columnName: 'employee_id' })
  declare employeeId: number

  @column({ columnName: 'role_name' })
  declare roleName: string

  @column({ columnName: 'booking_type' })
  declare bookingType: ResourceBookingType

  @column({ columnName: 'start_date' })
  declare startDate: string

  @column({ columnName: 'end_date' })
  declare endDate: string

  @column({ columnName: 'allocated_hours' })
  declare allocatedHours: number

  @column()
  declare status: ResourceBookingStatus

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Project, { foreignKey: 'projectId' })
  declare project: BelongsTo<typeof Project>

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  get bookingTypeLabel(): string {
    return this.bookingType === 'soft' ? 'Esnek Rezervasyon' : 'Kesin Atama'
  }
}

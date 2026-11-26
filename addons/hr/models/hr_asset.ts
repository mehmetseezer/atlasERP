import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HrEmployee from './hr_employee.ts'

export default class HrAsset extends BaseModel {
  static table = 'hr_assets'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'employee_id' })
  declare employeeId: number

  @column()
  declare code: string

  @column()
  declare name: string

  @column()
  declare category: 'laptop' | 'phone' | 'vehicle' | 'access_card' | 'other'

  @column({ columnName: 'serial_number' })
  declare serialNumber: string | null

  @column({ columnName: 'assigned_date' })
  declare assignedDate: string

  @column({ columnName: 'returned_date' })
  declare returnedDate: string | null

  @column()
  declare status: 'assigned' | 'returned' | 'lost' | 'damaged'

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>
}

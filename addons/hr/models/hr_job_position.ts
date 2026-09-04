import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HrDepartment from './hr_department.ts'
import HrApplicant from './hr_applicant.ts'

export default class HrJobPosition extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column({ columnName: 'department_id' })
  declare departmentId: number | null

  @column({ columnName: 'expected_employees' })
  declare expectedEmployees: number

  @column()
  declare status: 'recruiting' | 'closed'

  @column()
  declare description: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrDepartment, {
    foreignKey: 'departmentId',
  })
  declare department: BelongsTo<typeof HrDepartment>

  @hasMany(() => HrApplicant, {
    foreignKey: 'jobId',
  })
  declare applicants: HasMany<typeof HrApplicant>
}

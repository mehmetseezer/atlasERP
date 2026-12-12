import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'

export default class ProjectProgram extends BaseModel {
  static table = 'project_programs'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column()
  declare code: string

  @column()
  declare name: string

  @column()
  declare description: string | null

  @column({ columnName: 'sponsor_id' })
  declare sponsorId: number | null

  @column()
  declare budget: number

  @column()
  declare status: 'planned' | 'active' | 'on_hold' | 'completed'

  @column({ columnName: 'start_date' })
  declare startDate: string | null

  @column({ columnName: 'end_date' })
  declare endDate: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrEmployee, { foreignKey: 'sponsorId' })
  declare sponsor: BelongsTo<typeof HrEmployee>
}

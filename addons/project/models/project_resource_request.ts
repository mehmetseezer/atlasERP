import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Project from './project.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'

export default class ProjectResourceRequest extends BaseModel {
  static table = 'project_resource_requests'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare code: string

  @column()
  declare projectId: number

  @column()
  declare roleName: string

  @column()
  declare requiredSkills: string | null

  @column()
  declare requestedHours: number

  @column()
  declare startDate: string

  @column()
  declare endDate: string

  @column()
  declare priority: string

  @column()
  declare status: string

  @column()
  declare requestedById: number | null

  @column()
  declare assignedEmployeeId: number | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @belongsTo(() => Project, { foreignKey: 'projectId' })
  declare project: BelongsTo<typeof Project>

  @belongsTo(() => HrEmployee, { foreignKey: 'assignedEmployeeId' })
  declare assignedEmployee: BelongsTo<typeof HrEmployee>
}

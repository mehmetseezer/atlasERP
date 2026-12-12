import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Project from './project.ts'
import ProjectTask from './project_task.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'

export default class ProjectMaterialUsage extends BaseModel {
  static table = 'project_material_usages'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare projectId: number

  @column()
  declare taskId: number | null

  @column()
  declare productId: number | null

  @column()
  declare employeeId: number | null

  @column()
  declare itemName: string

  @column()
  declare quantity: number

  @column()
  declare unitCost: number

  @column()
  declare unitPrice: number

  @column()
  declare totalCost: number

  @column()
  declare totalSales: number

  @column()
  declare usageDate: string

  @column()
  declare approvalStatus: string

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @belongsTo(() => Project, { foreignKey: 'projectId' })
  declare project: BelongsTo<typeof Project>

  @belongsTo(() => ProjectTask, { foreignKey: 'taskId' })
  declare task: BelongsTo<typeof ProjectTask>

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>
}

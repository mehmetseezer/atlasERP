import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Project from './project.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'

export default class ProjectTask extends BaseModel {
  public static table = 'project_tasks'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'project_id' })
  declare projectId: number

  @column()
  declare title: string

  @column()
  declare description: string | null

  @column({ columnName: 'assigned_to' })
  declare assignedTo: number | null

  @column()
  declare stage: 'todo' | 'in_progress' | 'review' | 'done'

  @column()
  declare priority: number // 1: Low, 2: Normal, 3: High, 4: Urgent

  @column({ columnName: 'estimated_hours' })
  declare estimatedHours: number

  @column({ columnName: 'spent_hours' })
  declare spentHours: number

  @column()
  declare deadline: string | null

  @column({ columnName: 'is_completed' })
  declare isCompleted: boolean

  @column.dateTime({
    autoCreate: true,
    consume: (value) => {
      if (!value) return null
      if (typeof value === 'string') {
        const dt = DateTime.fromSQL(value)
        return dt.isValid ? dt : DateTime.fromISO(value)
      }
      return value
    },
  })
  declare createdAt: DateTime

  @column.dateTime({
    autoCreate: true,
    autoUpdate: true,
    consume: (value) => {
      if (!value) return null
      if (typeof value === 'string') {
        const dt = DateTime.fromSQL(value)
        return dt.isValid ? dt : DateTime.fromISO(value)
      }
      return value
    },
  })
  declare updatedAt: DateTime | null

  @belongsTo(() => Project, {
    foreignKey: 'projectId',
  })
  declare project: BelongsTo<typeof Project>

  @belongsTo(() => HrEmployee, {
    foreignKey: 'assignedTo',
  })
  declare assignee: BelongsTo<typeof HrEmployee>
}

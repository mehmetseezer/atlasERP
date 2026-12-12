import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProjectTask from './project_task.ts'

export type DependencyType = 'FS' | 'SS' | 'FF' | 'SF'

export default class ProjectTaskDependency extends BaseModel {
  static table = 'project_task_dependencies'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'project_id' })
  declare projectId: number

  @column({ columnName: 'predecessor_task_id' })
  declare predecessorTaskId: number

  @column({ columnName: 'successor_task_id' })
  declare successorTaskId: number

  @column({ columnName: 'dependency_type' })
  declare dependencyType: DependencyType

  @column({ columnName: 'lag_days' })
  declare lagDays: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @belongsTo(() => ProjectTask, { foreignKey: 'predecessorTaskId' })
  declare predecessor: BelongsTo<typeof ProjectTask>

  @belongsTo(() => ProjectTask, { foreignKey: 'successorTaskId' })
  declare successor: BelongsTo<typeof ProjectTask>
}

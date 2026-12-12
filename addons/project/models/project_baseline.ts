import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class ProjectBaseline extends BaseModel {
  static table = 'project_baselines'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'project_id' })
  declare projectId: number

  @column()
  declare name: string

  @column({ columnName: 'planned_budget' })
  declare plannedBudget: number

  @column({ columnName: 'planned_hours' })
  declare plannedHours: number

  @column({ columnName: 'baseline_end_date' })
  declare baselineEndDate: string | null

  @column({ columnName: 'snapshot_json' })
  declare snapshotJson: string | null

  @column({ columnName: 'created_by' })
  declare createdBy: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime
}

import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HrJobPosition from './hr_job_position.ts'
import {
  type RecruitmentStage,
  RECRUITMENT_STAGE_DEFINITIONS,
} from '../constants.ts'

export default class HrApplicant extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'job_id' })
  declare jobId: number

  @column()
  declare name: string

  @column()
  declare email: string

  @column()
  declare phone: string | null

  @column()
  declare stage: RecruitmentStage

  @column({ columnName: 'evaluation_score' })
  declare evaluationScore: number // 1-5

  get rating(): number {
    return this.evaluationScore || 3
  }

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrJobPosition, {
    foreignKey: 'jobId',
  })
  declare job: BelongsTo<typeof HrJobPosition>

  /**
   * 🏷️ Aday Aşaması meta verisi
   */
  get stageMeta() {
    return RECRUITMENT_STAGE_DEFINITIONS[this.stage] || RECRUITMENT_STAGE_DEFINITIONS.initial
  }
}

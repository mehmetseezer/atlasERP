import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HrJobPosition from './hr_job_position.ts'

export default class HrApplicant extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare jobId: number

  @column()
  declare name: string

  @column()
  declare email: string

  @column()
  declare phone: string | null

  @column()
  declare stage: 'initial' | 'interview' | 'offer' | 'hired' | 'refused'

  @column({ columnName: 'evaluation_score' })
  declare evaluationScore: number // 1-5

  get rating(): number {
    return this.evaluationScore || 3
  }

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrJobPosition, {
    foreignKey: 'jobId',
  })
  declare job: BelongsTo<typeof HrJobPosition>
}

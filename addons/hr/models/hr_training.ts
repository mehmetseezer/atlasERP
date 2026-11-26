import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import HrTrainingEnrollment from './hr_training_enrollment.ts'

export default class HrTraining extends BaseModel {
  static table = 'hr_trainings'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare title: string

  @column()
  declare category: 'isg' | 'technical' | 'leadership' | 'compliance' | 'onboarding'

  @column()
  declare provider: string | null

  @column()
  declare instructor: string | null

  @column()
  declare startDate: string

  @column()
  declare endDate: string | null

  @column()
  declare durationHours: number

  @column()
  declare cost: number

  @column({ consume: (v) => Boolean(v) })
  declare isMandatory: boolean

  @column()
  declare status: 'planned' | 'in_progress' | 'completed' | 'cancelled'

  @column()
  declare description: string | null

  @column()
  declare companyId: number | null

  @hasMany(() => HrTrainingEnrollment, { foreignKey: 'trainingId' })
  declare enrollments: HasMany<typeof HrTrainingEnrollment>

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}

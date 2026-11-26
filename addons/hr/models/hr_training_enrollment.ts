import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HrTraining from './hr_training.ts'
import HrEmployee from './hr_employee.ts'

export default class HrTrainingEnrollment extends BaseModel {
  static table = 'hr_training_enrollments'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare trainingId: number

  @column()
  declare employeeId: number

  @column()
  declare status: 'enrolled' | 'completed' | 'failed' | 'absent'

  @column()
  declare score: number | null

  @column()
  declare completedAt: string | null

  @column()
  declare certificateNo: string | null

  @belongsTo(() => HrTraining, { foreignKey: 'trainingId' })
  declare training: BelongsTo<typeof HrTraining>

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}

import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

export default class HrSkill extends BaseModel {
  static table = 'hr_skills'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare category: 'technical' | 'language' | 'certification' | 'soft_skill' | 'isg'

  @column()
  declare description: string | null

  @column()
  declare companyId: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}

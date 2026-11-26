import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HrEmployee from './hr_employee.ts'
import HrSkill from './hr_skill.ts'

export default class HrEmployeeSkill extends BaseModel {
  static table = 'hr_employee_skills'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare employeeId: number

  @column()
  declare skillId: number

  @column()
  declare proficiency: number

  @column()
  declare certifiedAt: string | null

  @column()
  declare expiresAt: string | null

  @column()
  declare certificateCode: string | null

  @column()
  declare notes: string | null

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  @belongsTo(() => HrSkill, { foreignKey: 'skillId' })
  declare skill: BelongsTo<typeof HrSkill>

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}

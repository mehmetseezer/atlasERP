import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HrEmployee from './hr_employee.ts'

export default class HrDisciplinaryRecord extends BaseModel {
  static table = 'hr_disciplinary_records'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare employeeId: number

  @column()
  declare recordType:
    | 'verbal_warning'
    | 'written_warning'
    | 'final_warning'
    | 'defense_request'
    | 'commendation'
    | 'award'

  @column()
  declare incidentDate: string

  @column()
  declare title: string

  @column()
  declare description: string | null

  @column()
  declare actionTaken: string | null

  @column()
  declare issuedBy: string | null

  @column()
  declare companyId: number | null

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}

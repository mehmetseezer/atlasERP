import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HrEmployee from './hr_employee.ts'

export type HrAdvanceStatus = 'pending' | 'approved' | 'rejected' | 'repaid'

export default class HrAdvance extends BaseModel {
  static table = 'hr_advances'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare employeeId: number

  @column()
  declare amount: number

  @column()
  declare installments: number

  @column()
  declare remainingAmount: number

  @column()
  declare monthlyDeduction: number

  @column()
  declare requestDate: string

  @column()
  declare reason: string | null

  @column()
  declare status: HrAdvanceStatus

  @column()
  declare approvedBy: string | null

  @column()
  declare companyId: number | null

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}

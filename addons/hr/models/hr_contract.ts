import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HrEmployee from './hr_employee.ts'

export type HrContractType = 'indefinite' | 'fixed_term' | 'part_time' | 'intern' | 'contractor'
export type HrContractStatus = 'active' | 'expired' | 'terminated' | 'superseded'

export default class HrContract extends BaseModel {
  static table = 'hr_contracts'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare employeeId: number

  @column()
  declare contractType: HrContractType

  @column()
  declare title: string

  @column()
  declare startDate: string

  @column()
  declare endDate: string | null

  @column()
  declare probationEndDate: string | null

  @column()
  declare salary: number

  @column()
  declare currencyCode: string

  @column()
  declare status: HrContractStatus

  @column()
  declare notes: string | null

  @column()
  declare companyId: number | null

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}

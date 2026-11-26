import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HrEmployee from './hr_employee.ts'

export type HrBenefitType =
  'meal' | 'transport' | 'health_insurance' | 'fuel' | 'phone' | 'bonus' | 'other'

export default class HrBenefit extends BaseModel {
  static table = 'hr_benefits'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare employeeId: number

  @column()
  declare benefitType: HrBenefitType

  @column()
  declare title: string

  @column()
  declare monthlyAmount: number

  @column()
  declare currencyCode: string

  @column()
  declare startDate: string

  @column()
  declare endDate: string | null

  @column({ consume: (v) => Boolean(v) })
  declare isTaxable: boolean

  @column({ consume: (v) => Boolean(v) })
  declare isActive: boolean

  @column()
  declare companyId: number | null

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}

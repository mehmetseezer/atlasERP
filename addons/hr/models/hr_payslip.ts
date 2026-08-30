import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HrEmployee from './hr_employee.ts'

export default class HrPayslip extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'PAY-2026-08-0001'

  @column()
  declare employeeId: number

  @column()
  declare period: string // '2026-08'

  @column()
  declare grossSalary: number

  @column()
  declare sgkWorker: number

  @column()
  declare unemploymentWorker: number

  @column()
  declare incomeTax: number

  @column()
  declare stampTax: number

  @column()
  declare netSalary: number

  @column()
  declare sgkEmployer: number

  @column()
  declare unemploymentEmployer: number

  @column()
  declare totalCost: number

  @column()
  declare status: 'draft' | 'confirmed' | 'paid'

  @column()
  declare paymentDate: string | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrEmployee, {
    foreignKey: 'employeeId',
  })
  declare employee: BelongsTo<typeof HrEmployee>
}

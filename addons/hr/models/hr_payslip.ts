import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HrEmployee from './hr_employee.ts'

export default class HrPayslip extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'PAY-2026-08-0001'

  @column({ columnName: 'employee_id' })
  declare employeeId: number

  @column()
  declare period: string // '2026-08'

  @column({ columnName: 'gross_salary' })
  declare grossSalary: number

  @column({ columnName: 'sgk_worker' })
  declare sgkWorker: number

  @column({ columnName: 'unemployment_worker' })
  declare unemploymentWorker: number

  @column({ columnName: 'income_tax' })
  declare incomeTax: number

  @column({ columnName: 'stamp_tax' })
  declare stampTax: number

  @column({ columnName: 'net_salary' })
  declare netSalary: number

  @column({ columnName: 'sgk_employer' })
  declare sgkEmployer: number

  @column({ columnName: 'unemployment_employer' })
  declare unemploymentEmployer: number

  @column({ columnName: 'total_cost' })
  declare totalCost: number

  @column()
  declare status: 'draft' | 'confirmed' | 'paid'

  @column({ columnName: 'payment_date' })
  declare paymentDate: string | null

  @column({ columnName: 'journal_entry_id' })
  declare journalEntryId: number | null

  @column({ columnName: 'bonus_amount' })
  declare bonusAmount: number

  @column({ columnName: 'deduction_amount' })
  declare deductionAmount: number

  @column({ columnName: 'overtime_hours' })
  declare overtimeHours: number

  @column({ columnName: 'overtime_amount' })
  declare overtimeAmount: number

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrEmployee, {
    foreignKey: 'employeeId',
  })
  declare employee: BelongsTo<typeof HrEmployee>
}

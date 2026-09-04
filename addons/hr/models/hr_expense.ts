import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type ExpenseCategory,
  type ExpenseStatus,
  getExpenseCategoryMeta,
  EXPENSE_STATUS_DEFINITIONS,
} from '../constants.ts'
import HrEmployee from './hr_employee.ts'

export default class HrExpense extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'EXP-2026-0001'

  @column({ columnName: 'employee_id' })
  declare employeeId: number

  @column()
  declare date: string

  @column()
  declare category: ExpenseCategory

  @column()
  declare name: string

  @column()
  declare amount: number

  @column({ columnName: 'tax_amount' })
  declare taxAmount: number

  @column({ columnName: 'receipt_ref' })
  declare receiptRef: string | null

  @column()
  declare status: ExpenseStatus

  @column({ columnName: 'approved_by' })
  declare approvedBy: string | null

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

  /**
   * 🏷️ Kategori meta verisi
   */
  get categoryMeta() {
    return getExpenseCategoryMeta(this.category)
  }

  /**
   * 🏷️ Durum meta verisi
   */
  get statusMeta() {
    return EXPENSE_STATUS_DEFINITIONS[this.status] || EXPENSE_STATUS_DEFINITIONS.draft
  }
}

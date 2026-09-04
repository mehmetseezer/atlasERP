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
import Contact from '../../contacts/models/contact.ts'
import SalesOrder from '../../sales/models/sales_order.ts'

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

  @column({ columnName: 'is_billable', consume: (v) => Boolean(v) })
  declare isBillable: boolean

  @column({ columnName: 'contact_id' })
  declare contactId: number | null

  @column({ columnName: 'sales_order_id' })
  declare salesOrderId: number | null

  @column({ columnName: 'is_invoiced', consume: (v) => Boolean(v) })
  declare isInvoiced: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrEmployee, {
    foreignKey: 'employeeId',
  })
  declare employee: BelongsTo<typeof HrEmployee>

  @belongsTo(() => Contact, {
    foreignKey: 'contactId',
  })
  declare contact: BelongsTo<typeof Contact>

  @belongsTo(() => SalesOrder, {
    foreignKey: 'salesOrderId',
  })
  declare salesOrder: BelongsTo<typeof SalesOrder>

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

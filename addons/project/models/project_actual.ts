import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Project from './project.ts'
import ProjectContract from './project_contract.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'

export type ActualTransactionType = 'cost' | 'unbilled_sales' | 'billed_sales'
export type ActualTransactionClass = 'time' | 'expense' | 'milestone' | 'fee' | 'material'
export type ActualBillingStatus = 'ready_to_invoice' | 'invoiced' | 'not_chargeable'
export type ActualBillingType = 'chargeable' | 'non_chargeable' | 'complimentary'

export default class ProjectActual extends BaseModel {
  static table = 'project_actuals'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string

  @column({ columnName: 'project_id' })
  declare projectId: number

  @column({ columnName: 'contract_id' })
  declare contractId: number | null

  @column({ columnName: 'employee_id' })
  declare employeeId: number | null

  @column({ columnName: 'transaction_type' })
  declare transactionType: ActualTransactionType

  @column({ columnName: 'transaction_class' })
  declare transactionClass: ActualTransactionClass

  @column({ columnName: 'transaction_date' })
  declare transactionDate: string

  @column()
  declare quantity: number

  @column({ columnName: 'unit_price' })
  declare unitPrice: number

  @column()
  declare amount: number

  @column({ columnName: 'billing_status' })
  declare billingStatus: ActualBillingStatus

  @column({ columnName: 'billing_type' })
  declare billingType: ActualBillingType

  @column({ columnName: 'proforma_invoice_id' })
  declare proformaInvoiceId: number | null

  @column({ columnName: 'invoice_id' })
  declare invoiceId: number | null

  @column()
  declare description: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Project, { foreignKey: 'projectId' })
  declare project: BelongsTo<typeof Project>

  @belongsTo(() => ProjectContract, { foreignKey: 'contractId' })
  declare contract: BelongsTo<typeof ProjectContract>

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  get transactionTypeMeta(): { label: string; badgeColor: string } {
    if (this.transactionType === 'billed_sales') {
      return { label: 'Faturalanan Satış', badgeColor: 'emerald' }
    }
    if (this.transactionType === 'unbilled_sales') {
      return { label: 'Faturalanacak Satış', badgeColor: 'amber' }
    }
    return { label: 'Maliyet', badgeColor: 'neutral' }
  }

  get classLabel(): string {
    const map: Record<string, string> = {
      time: 'Zaman / Efor',
      expense: 'Masraf',
      milestone: 'Kilometre Taşı',
      fee: 'Hizmet Bedeli',
      material: 'Malzeme',
    }
    return map[this.transactionClass] || this.transactionClass
  }
}

import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class InvoicingSetting extends BaseModel {
  static table = 'invoicing_settings'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'default_tax_rate' })
  declare defaultTaxRate: number

  @column({ columnName: 'payment_terms_days' })
  declare paymentTermsDays: number

  @column({ columnName: 'auto_post_journal' })
  declare autoPostJournal: boolean

  @column({ columnName: 'enforce_fiscal_lock' })
  declare enforceFiscalLock: boolean

  @column({ columnName: 'lock_date' })
  declare lockDate: string | null

  @column({ columnName: 'einvoice_scenario' })
  declare einvoiceScenario: string

  @column({ columnName: 'bank_reconcile_tolerance' })
  declare bankReconcileTolerance: number

  @column({ columnName: 'invoice_prefix' })
  declare invoicePrefix: string

  @column({ columnName: 'bill_prefix' })
  declare billPrefix: string

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

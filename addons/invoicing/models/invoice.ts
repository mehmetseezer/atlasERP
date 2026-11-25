import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type InvoiceType,
  type InvoiceStatus,
  type PaymentState,
  getInvoiceTypeMeta,
  getInvoiceStatusMeta,
  getPaymentStateMeta,
} from '../constants.ts'
import Contact from '../../contacts/models/contact.ts'
import InvoiceLine from './invoice_line.ts'
import InvoicePayment from './invoice_payment.ts'
import Currency from '../../base/models/currency.ts'

export default class Invoice extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @column()
  declare ref: string // INV-2026-0001 or BILL-2026-0001

  @column()
  declare uuid: string | null // ETTN (36 karakter)

  @column({ columnName: 'profile_id' })
  declare profileId: string // TICARIFATURA, TEMELFATURA, EARSIVFATURA

  @column({ columnName: 'invoice_type_code' })
  declare invoiceTypeCode: string // SATIS, IADE, TEVKIFAT, ISTISNA

  @column()
  declare type: InvoiceType

  @column({ columnName: 'contact_id' })
  declare contactId: number

  @column({ columnName: 'invoice_date' })
  declare invoiceDate: string

  @column({ columnName: 'due_date' })
  declare dueDate: string | null

  @column()
  declare status: InvoiceStatus

  @column({ columnName: 'payment_state' })
  declare paymentState: PaymentState

  @column({ columnName: 'source_document' })
  declare sourceDocument: string | null

  @column({ columnName: 'untaxed_amount' })
  declare untaxedAmount: number

  @column({ columnName: 'tax_amount' })
  declare taxAmount: number

  @column({ columnName: 'total_amount' })
  declare totalAmount: number

  @column({ columnName: 'currency_id' })
  declare currencyId: number | null

  @column({ columnName: 'currency_rate' })
  declare currencyRate: number | null

  @column({ columnName: 'amount_total_currency' })
  declare amountTotalCurrency: number | null

  @column({ columnName: 'amount_paid' })
  declare amountPaid: number

  @column({ columnName: 'amount_residual' })
  declare amountResidual: number

  @belongsTo(() => Currency, { foreignKey: 'currencyId' })
  declare currency: BelongsTo<typeof Currency>

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Contact, { foreignKey: 'contactId' })
  declare contact: BelongsTo<typeof Contact>

  @hasMany(() => InvoiceLine, { foreignKey: 'invoiceId' })
  declare lines: HasMany<typeof InvoiceLine>

  @hasMany(() => InvoicePayment, { foreignKey: 'invoiceId' })
  declare payments: HasMany<typeof InvoicePayment>

  /**
   * 🏷️ Fatura türü meta verisi
   */
  get typeMeta() {
    return getInvoiceTypeMeta(this.type)
  }

  /**
   * 🏷️ Fatura durumu meta verisi
   */
  get statusMeta() {
    return getInvoiceStatusMeta(this.status)
  }

  /**
   * 💳 Ödeme durumu meta verisi
   */
  get paymentStateMeta() {
    return getPaymentStateMeta(this.paymentState)
  }
}

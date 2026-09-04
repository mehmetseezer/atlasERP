import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import { type PaymentMethod, getPaymentMethodMeta } from '../constants.ts'
import Invoice from './invoice.ts'
import Currency from '../../base/models/currency.ts'
import AccountJournalEntry from './account_journal_entry.ts'

export default class InvoicePayment extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'invoice_id' })
  declare invoiceId: number

  @column()
  declare amount: number // Ödenen TL Tutarı (Base currency)

  @column({ columnName: 'payment_date' })
  declare paymentDate: string

  @column({ columnName: 'payment_method' })
  declare paymentMethod: PaymentMethod

  @column()
  declare reference: string | null

  @column()
  declare notes: string | null

  // ── Çoklu Para Birimi & Kur Farkı (FX) Alanları ──────────────────────────────
  @column({ columnName: 'currency_id' })
  declare currencyId: number | null

  @column({ columnName: 'currency_rate' })
  declare currencyRate: number | null // Ödeme anındaki kur

  @column({ columnName: 'amount_currency' })
  declare amountCurrency: number | null // Ödenen döviz tutarı ($1.000 vb.)

  @column({ columnName: 'fx_amount' })
  declare fxAmount: number // Net Kur Farkı (+ = 646 Kâr, - = 656 Zarar)

  @column({ columnName: 'journal_entry_id' })
  declare journalEntryId: number | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Invoice, { foreignKey: 'invoiceId' })
  declare invoice: BelongsTo<typeof Invoice>

  @belongsTo(() => Currency, { foreignKey: 'currencyId' })
  declare currency: BelongsTo<typeof Currency>

  @belongsTo(() => AccountJournalEntry, { foreignKey: 'journalEntryId' })
  declare journalEntry: BelongsTo<typeof AccountJournalEntry>

  /**
   * 🏷️ Ödeme yöntemi meta verisi
   */
  get paymentMethodMeta() {
    return getPaymentMethodMeta(this.paymentMethod)
  }
}

import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import BankStatement from './bank_statement.ts'
import Contact from '../../contacts/models/contact.ts'
import Invoice from './invoice.ts'
import AccountJournalEntry from './account_journal_entry.ts'

export default class BankStatementLine extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'statement_id' })
  declare statementId: number

  @column()
  declare date: string

  @column({ columnName: 'payment_ref' })
  declare paymentRef: string

  @column({ columnName: 'partner_name' })
  declare partnerName: string | null

  @column({ columnName: 'partner_id' })
  declare partnerId: number | null

  @column()
  declare amount: number

  @column({ columnName: 'invoice_id' })
  declare invoiceId: number | null

  @column({ columnName: 'journal_entry_id' })
  declare journalEntryId: number | null

  @column({ columnName: 'is_reconciled', consume: (v) => Boolean(v) })
  declare isReconciled: boolean

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => BankStatement, { foreignKey: 'statementId' })
  declare statement: BelongsTo<typeof BankStatement>

  @belongsTo(() => Contact, { foreignKey: 'partnerId' })
  declare partner: BelongsTo<typeof Contact>

  @belongsTo(() => Invoice, { foreignKey: 'invoiceId' })
  declare invoice: BelongsTo<typeof Invoice>

  @belongsTo(() => AccountJournalEntry, { foreignKey: 'journalEntryId' })
  declare journalEntry: BelongsTo<typeof AccountJournalEntry>
}

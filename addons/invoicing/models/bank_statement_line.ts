import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import BankStatement from './bank_statement.ts'
import Contact from '../../contacts/models/contact.ts'
import Invoice from './invoice.ts'
import AccountJournalEntry from './account_journal_entry.ts'

export default class BankStatementLine extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare statementId: number

  @column()
  declare date: string

  @column()
  declare paymentRef: string

  @column()
  declare partnerName: string | null

  @column()
  declare partnerId: number | null

  @column()
  declare amount: number

  @column()
  declare invoiceId: number | null

  @column()
  declare journalEntryId: number | null

  @column()
  declare isReconciled: boolean

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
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

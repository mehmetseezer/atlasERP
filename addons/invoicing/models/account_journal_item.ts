import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import AccountJournalEntry from './account_journal_entry.ts'
import AccountAccount from './account_account.ts'
import Contact from '../../contacts/models/contact.ts'
import Currency from '../../base/models/currency.ts'

export default class AccountJournalItem extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'entry_id' })
  declare entryId: number

  @column({ columnName: 'account_id' })
  declare accountId: number

  @column({ columnName: 'contact_id' })
  declare contactId: number | null

  @column()
  declare name: string

  @column()
  declare debit: number

  @column()
  declare credit: number

  @column({ columnName: 'currency_id' })
  declare currencyId: number | null

  @column({ columnName: 'amount_currency' })
  declare amountCurrency: number | null

  @column({ columnName: 'matching_number' })
  declare matchingNumber: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Currency, {
    foreignKey: 'currencyId',
  })
  declare currency: BelongsTo<typeof Currency>

  @belongsTo(() => AccountJournalEntry, {
    foreignKey: 'entryId',
  })
  declare entry: BelongsTo<typeof AccountJournalEntry>

  @belongsTo(() => AccountAccount, {
    foreignKey: 'accountId',
  })
  declare account: BelongsTo<typeof AccountAccount>

  @belongsTo(() => Contact, {
    foreignKey: 'contactId',
  })
  declare contact: BelongsTo<typeof Contact>
}

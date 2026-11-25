import { DateTime } from 'luxon'
import { BaseModel, column, hasMany, beforeUpdate, beforeDelete } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import AccountJournalItem from './account_journal_item.ts'
import type { JournalType } from '../constants.ts'
import { PostedJournalImmutableError } from '../errors.ts'

export default class AccountJournalEntry extends BaseModel {
  @beforeUpdate()
  static preventPostedMutation(entry: AccountJournalEntry) {
    if (entry.$original.status === 'posted') {
      throw new PostedJournalImmutableError(entry.name)
    }
  }

  @beforeDelete()
  static preventPostedDeletion(entry: AccountJournalEntry) {
    if (entry.$original.status === 'posted' || entry.status === 'posted') {
      throw new PostedJournalImmutableError(entry.name)
    }
  }

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @column()
  declare name: string // 'YEV-2026-0001'

  @column()
  declare date: string

  @column({ columnName: 'journal_type' })
  declare journalType: JournalType

  @column()
  declare ref: string | null

  @column()
  declare notes: string | null

  @column()
  declare status: 'draft' | 'posted' | 'cancelled'

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @hasMany(() => AccountJournalItem, {
    foreignKey: 'entryId',
  })
  declare items: HasMany<typeof AccountJournalItem>
}

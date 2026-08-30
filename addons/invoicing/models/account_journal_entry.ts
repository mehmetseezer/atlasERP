import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import AccountJournalItem from './account_journal_item.ts'

export default class AccountJournalEntry extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string // 'YEV-2026-0001'

  @column()
  declare date: string

  @column()
  declare journalType: 'general' | 'sale' | 'purchase' | 'bank' | 'cash'

  @column()
  declare ref: string | null

  @column()
  declare notes: string | null

  @column()
  declare status: 'draft' | 'posted' | 'cancelled'

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @hasMany(() => AccountJournalItem, {
    foreignKey: 'entryId',
  })
  declare items: HasMany<typeof AccountJournalItem>
}

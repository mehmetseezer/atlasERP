import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import AccountJournalItem from './account_journal_item.ts'

export default class AccountAccount extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // '100', '102', '120', '320', '600'

  @column()
  declare name: string

  @column()
  declare type: 'asset' | 'liability' | 'equity' | 'income' | 'expense'

  @column()
  declare currency: string

  @column()
  declare reconcile: boolean

  @column()
  declare isActive: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @hasMany(() => AccountJournalItem, {
    foreignKey: 'accountId',
  })
  declare items: HasMany<typeof AccountJournalItem>
}

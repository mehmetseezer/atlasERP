import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import AccountJournalItem from './account_journal_item.ts'
import type { AccountType } from '../constants.ts'

export default class AccountAccount extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // '100', '102', '120', '320', '600'

  @column()
  declare name: string

  @column()
  declare type: AccountType

  @column()
  declare currency: string

  @column()
  declare reconcile: boolean

  @column({ columnName: 'is_active' })
  declare isActive: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @hasMany(() => AccountJournalItem, {
    foreignKey: 'accountId',
  })
  declare items: HasMany<typeof AccountJournalItem>
}

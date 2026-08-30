import { DateTime } from 'luxon'
import { BaseModel, column, hasMany, belongsTo } from '@adonisjs/lucid/orm'
import type { HasMany, BelongsTo } from '@adonisjs/lucid/types/relations'
import BankStatementLine from './bank_statement_line.ts'
import AccountAccount from './account_account.ts'

export default class BankStatement extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare accountId: number | null

  @column()
  declare date: string

  @column()
  declare startingBalance: number

  @column()
  declare endingBalance: number

  @column()
  declare status: 'draft' | 'posted'

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => AccountAccount, { foreignKey: 'accountId' })
  declare account: BelongsTo<typeof AccountAccount>

  @hasMany(() => BankStatementLine, { foreignKey: 'statementId' })
  declare lines: HasMany<typeof BankStatementLine>
}

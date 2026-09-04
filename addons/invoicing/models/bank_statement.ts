import { DateTime } from 'luxon'
import { BaseModel, column, hasMany, belongsTo } from '@adonisjs/lucid/orm'
import type { HasMany, BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import BankStatementLine from './bank_statement_line.ts'
import AccountAccount from './account_account.ts'

export default class BankStatement extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column({ columnName: 'account_id' })
  declare accountId: number | null

  @column()
  declare date: string

  @column({ columnName: 'starting_balance' })
  declare startingBalance: number

  @column({ columnName: 'ending_balance' })
  declare endingBalance: number

  @column()
  declare status: 'draft' | 'posted'

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => AccountAccount, { foreignKey: 'accountId' })
  declare account: BelongsTo<typeof AccountAccount>

  @hasMany(() => BankStatementLine, { foreignKey: 'statementId' })
  declare lines: HasMany<typeof BankStatementLine>
}

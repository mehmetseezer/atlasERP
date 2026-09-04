import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import AccountAccount from './account_account.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class AccountReconcileModel extends BaseModel {
  static table = 'account_reconcile_models'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column({ columnName: 'rule_type' })
  declare ruleType: 'invoice_matching' | 'writeoff_rule'

  @column({ columnName: 'match_type' })
  declare matchType: 'exact' | 'partner' | 'ref' | 'tolerance'

  @column({ columnName: 'tolerance_amount' })
  declare toleranceAmount: number

  @column({ columnName: 'write_off_account_id' })
  declare writeOffAccountId: number | null

  @column({ columnName: 'auto_validate', consume: (v) => Boolean(v) })
  declare autoValidate: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => AccountAccount, {
    foreignKey: 'writeOffAccountId',
  })
  declare writeOffAccount: BelongsTo<typeof AccountAccount>
}

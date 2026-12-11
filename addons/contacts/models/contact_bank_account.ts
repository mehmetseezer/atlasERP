import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Contact from './contact.ts'

export default class ContactBankAccount extends BaseModel {
  static table = 'contact_bank_accounts'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'contact_id' })
  declare contactId: number

  @column({ columnName: 'bank_name' })
  declare bankName: string

  @column({ columnName: 'branch_name' })
  declare branchName: string | null

  @column({ columnName: 'branch_code' })
  declare branchCode: string | null

  @column({ columnName: 'account_holder' })
  declare accountHolder: string | null

  @column()
  declare iban: string

  @column({ columnName: 'swift_bic' })
  declare swiftBic: string | null

  @column({ columnName: 'currency_code' })
  declare currencyCode: string

  @column({ columnName: 'is_default', consume: (v) => Boolean(v) })
  declare isDefault: boolean

  @column({ columnName: 'is_verified', consume: (v) => Boolean(v) })
  declare isVerified: boolean

  @column()
  declare notes: string | null

  @belongsTo(() => Contact, { foreignKey: 'contactId' })
  declare contact: BelongsTo<typeof Contact>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

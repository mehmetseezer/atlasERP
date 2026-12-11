import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Contact from './contact.ts'
import ContactPaymentTerm from './contact_payment_term.ts'

export default class ContactCompanyView extends BaseModel {
  static table = 'contact_company_views'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'contact_id' })
  declare contactId: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'ar_account_code' })
  declare arAccountCode: string | null

  @column({ columnName: 'ap_account_code' })
  declare apAccountCode: string | null

  @column({ columnName: 'payment_term_override_id' })
  declare paymentTermOverrideId: number | null

  @column({ columnName: 'credit_limit_override' })
  declare creditLimitOverride: number | null

  @column({ columnName: 'is_blocked', consume: (v) => Boolean(v) })
  declare isBlocked: boolean

  @column({ columnName: 'block_reason' })
  declare blockReason: string | null

  @belongsTo(() => Contact, { foreignKey: 'contactId' })
  declare contact: BelongsTo<typeof Contact>

  @belongsTo(() => ContactPaymentTerm, { foreignKey: 'paymentTermOverrideId' })
  declare paymentTermOverride: BelongsTo<typeof ContactPaymentTerm>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Contact from '../../contacts/models/contact.ts'

export default class PurchaseAgreement extends BaseModel {
  static table = 'purchase_agreements'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare ref: string

  @column()
  declare title: string

  @column({ columnName: 'supplier_id' })
  declare supplierId: number

  @column({ columnName: 'agreement_type' })
  declare agreementType: 'blanket' | 'call_off' | 'contract'

  @column({ columnName: 'start_date' })
  declare startDate: string

  @column({ columnName: 'end_date' })
  declare endDate: string

  @column({ columnName: 'target_amount' })
  declare targetAmount: number

  @column({ columnName: 'consumed_amount' })
  declare consumedAmount: number

  @column({ columnName: 'currency_code' })
  declare currencyCode: string

  @column({ columnName: 'payment_terms' })
  declare paymentTerms: string | null

  @column()
  declare status: 'draft' | 'active' | 'expired' | 'terminated'

  @column()
  declare notes: string | null

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @belongsTo(() => Contact, { foreignKey: 'supplierId' })
  declare supplier: BelongsTo<typeof Contact>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ContactPaymentTerm from './contact_payment_term.ts'

export default class ContactSegment extends BaseModel {
  static table = 'contact_segments'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string

  @column()
  declare name: string

  @column({ columnName: 'partner_scope' })
  declare partnerScope: string

  @column({ columnName: 'default_payment_term_id' })
  declare defaultPaymentTermId: number | null

  @column({ columnName: 'default_credit_limit' })
  declare defaultCreditLimit: number

  @column()
  declare color: string

  @column()
  declare description: string | null

  @column({ columnName: 'is_active', consume: (v) => Boolean(v) })
  declare isActive: boolean

  @belongsTo(() => ContactPaymentTerm, { foreignKey: 'defaultPaymentTermId' })
  declare defaultPaymentTerm: BelongsTo<typeof ContactPaymentTerm>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

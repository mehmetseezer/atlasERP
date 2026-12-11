import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Contact from '../../contacts/models/contact.ts'
import PurchaseRfq from './purchase_rfq.ts'

export default class PurchaseRfqBid extends BaseModel {
  static table = 'purchase_rfq_bids'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'rfq_id' })
  declare rfqId: number

  @column({ columnName: 'supplier_id' })
  declare supplierId: number

  @column({ columnName: 'total_price' })
  declare totalPrice: number

  @column({ columnName: 'currency_code' })
  declare currencyCode: string

  @column({ columnName: 'lead_time_days' })
  declare leadTimeDays: number

  @column({ columnName: 'payment_terms' })
  declare paymentTerms: string | null

  @column({ columnName: 'quality_score' })
  declare qualityScore: number

  @column({ columnName: 'is_winner', consume: (v) => Boolean(v) })
  declare isWinner: boolean

  @column()
  declare notes: string | null

  @belongsTo(() => PurchaseRfq, { foreignKey: 'rfqId' })
  declare rfq: BelongsTo<typeof PurchaseRfq>

  @belongsTo(() => Contact, { foreignKey: 'supplierId' })
  declare supplier: BelongsTo<typeof Contact>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

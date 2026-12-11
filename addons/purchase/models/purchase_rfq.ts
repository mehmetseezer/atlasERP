import { DateTime } from 'luxon'
import { BaseModel, column, hasMany, belongsTo } from '@adonisjs/lucid/orm'
import type { HasMany, BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Contact from '../../contacts/models/contact.ts'
import PurchaseRfqBid from './purchase_rfq_bid.ts'

export default class PurchaseRfq extends BaseModel {
  static table = 'purchase_rfqs'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare ref: string

  @column()
  declare title: string

  @column({ columnName: 'requisition_id' })
  declare requisitionId: number | null

  @column({ columnName: 'deadline_date' })
  declare deadlineDate: string | null

  @column()
  declare status: 'open' | 'comparing' | 'awarded' | 'closed'

  @column({ columnName: 'awarded_vendor_id' })
  declare awardedVendorId: number | null

  @column({ columnName: 'awarded_po_id' })
  declare awardedPoId: number | null

  @column()
  declare notes: string | null

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @belongsTo(() => Contact, { foreignKey: 'awardedVendorId' })
  declare awardedVendor: BelongsTo<typeof Contact>

  @hasMany(() => PurchaseRfqBid, { foreignKey: 'rfqId' })
  declare bids: HasMany<typeof PurchaseRfqBid>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

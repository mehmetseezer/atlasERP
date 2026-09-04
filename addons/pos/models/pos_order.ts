import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import PosSession from './pos_session.ts'
import PosOrderLine from './pos_order_line.ts'
import Contact from '../../contacts/models/contact.ts'
import {
  type PosPaymentMethod,
  type PosOrderStatus,
  getPosOrderStatusMeta,
  getPosPaymentMethodMeta,
} from '../constants.ts'

export default class PosOrder extends BaseModel {
  static table = 'pos_orders'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare ref: string // 'POS-ORD-2026-0001'

  @column({ columnName: 'session_id' })
  declare sessionId: number

  @column({ columnName: 'contact_id' })
  declare contactId: number | null

  @column({ columnName: 'total_amount' })
  declare totalAmount: number

  @column({ columnName: 'payment_method' })
  declare paymentMethod: PosPaymentMethod

  @column({ columnName: 'amount_tendered' })
  declare amountTendered: number

  @column({ columnName: 'amount_change' })
  declare amountChange: number

  @column()
  declare status: PosOrderStatus

  @column({ columnName: 'order_date' })
  declare orderDate: string

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => PosSession, {
    foreignKey: 'sessionId',
  })
  declare session: BelongsTo<typeof PosSession>

  @belongsTo(() => Contact, {
    foreignKey: 'contactId',
  })
  declare customer: BelongsTo<typeof Contact>

  @hasMany(() => PosOrderLine, {
    foreignKey: 'orderId',
  })
  declare lines: HasMany<typeof PosOrderLine>

  /**
   * 🏷️ Durum Meta (SSOT)
   */
  get statusMeta() {
    return getPosOrderStatusMeta(this.status)
  }

  /**
   * 💳 Ödeme Yöntemi Meta (SSOT)
   */
  get paymentMethodMeta() {
    return getPosPaymentMethodMeta(this.paymentMethod)
  }

  /**
   * 💰 Formatlanmış Toplam Tutar
   */
  get formattedTotalAmount(): string {
    return `₺${Number(this.totalAmount || 0).toLocaleString('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
  }

  /**
   * 📦 Kalem Çeşit Sayısı
   */
  get lineCount(): number {
    return this.lines?.length || 0
  }
}

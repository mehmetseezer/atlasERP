import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import PosOrder from './pos_order.ts'
import {
  type PosSessionStatus,
  getPosSessionStatusMeta,
} from '../constants.ts'

export default class PosSession extends BaseModel {
  static table = 'pos_sessions'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string // 'POS/2026/0001'

  @column({ columnName: 'cashier_name' })
  declare cashierName: string

  @column({ columnName: 'opening_cash' })
  declare openingCash: number

  @column({ columnName: 'closing_cash' })
  declare closingCash: number

  @column({ columnName: 'total_sales' })
  declare totalSales: number

  @column()
  declare status: PosSessionStatus

  @column.dateTime({ columnName: 'opened_at', consume: (v) => safeDateTime(v) })
  declare openedAt: DateTime

  @column.dateTime({ columnName: 'closed_at', consume: (v) => safeDateTime(v) })
  declare closedAt: DateTime | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @hasMany(() => PosOrder, {
    foreignKey: 'sessionId',
  })
  declare orders: HasMany<typeof PosOrder>

  /**
   * 🏷️ Oturum Durum Meta (SSOT)
   */
  get statusMeta() {
    return getPosSessionStatusMeta(this.status)
  }

  /**
   * 🔓 Kasa oturumu açık mı?
   */
  get isOpen(): boolean {
    return this.status === 'opened'
  }

  /**
   * 💰 Formatlanmış Toplam Satış
   */
  get formattedTotalSales(): string {
    return `₺${Number(this.totalSales || 0).toLocaleString('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
  }

  /**
   * 💵 Formatlanmış Açılış Nakdi
   */
  get formattedOpeningCash(): string {
    return `₺${Number(this.openingCash || 0).toLocaleString('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
  }

  /**
   * 💵 Kasa Sayım Farkı (Closing - (Opening + Sales))
   */
  get cashDifference(): number {
    if (this.closingCash === null || this.closingCash === undefined) return 0
    return Number(this.closingCash) - (Number(this.openingCash || 0) + Number(this.totalSales || 0))
  }

  /**
   * 🧾 Sipariş / Fiş Adedi
   */
  get orderCount(): number {
    return this.orders?.length || 0
  }
}

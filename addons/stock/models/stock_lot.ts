import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductTemplate from '../../product/models/product_template.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type LotExpirationStatus,
  getLotExpirationStatusMeta,
} from '../constants.ts'

export default class StockLot extends BaseModel {
  static table = 'stock_lots'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column({ columnName: 'product_id' })
  declare productId: number

  @column.date({ columnName: 'expiration_date' })
  declare expirationDate: DateTime | null

  @column.date({ columnName: 'alert_date' })
  declare alertDate: DateTime | null

  @column.date({ columnName: 'removal_date' })
  declare removalDate: DateTime | null

  @column.date({ columnName: 'use_date' })
  declare useDate: DateTime | null

  @column({ columnName: 'on_hand' })
  declare onHand: number

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, {
    foreignKey: 'productId',
  })
  declare product: BelongsTo<typeof ProductTemplate>

  /**
   * ⏳ SKT Kalan Gün Sayısı
   */
  get daysUntilExpiration(): number | null {
    if (!this.expirationDate) return null
    const expDate = safeDateTime(this.expirationDate)
    if (!expDate) return null
    const today = DateTime.now().startOf('day')
    const exp = expDate.startOf('day')
    return Math.floor(exp.diff(today, 'days').days)
  }

  /**
   * 🚦 SKT Sağlık / Erken Uyarı Durumu
   */
  get expirationStatus(): LotExpirationStatus {
    if (!this.expirationDate) return 'none'
    const days = this.daysUntilExpiration
    if (days === null) return 'none'
    if (days < 0) return 'expired'
    if (days <= 30) return 'expiring_soon'
    return 'valid'
  }

  get expirationStatusMeta() {
    return getLotExpirationStatusMeta(this.expirationStatus)
  }
}

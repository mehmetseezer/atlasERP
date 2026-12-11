import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import QualityCheck from './quality_check.ts'

export type QuarantineSourceType = 'incoming' | 'production' | 'customer_return' | 'internal'
export type QuarantineStatus =
  'quarantined' | 'released' | 'rework' | 'returned_vendor' | 'scrapped'

export const QUARANTINE_STATUS_META: Record<
  QuarantineStatus,
  { label: string; badgeColor: string }
> = {
  quarantined: { label: 'Karantinada (Bloke)', badgeColor: 'amber' },
  released: { label: 'Serbest Bırakıldı', badgeColor: 'emerald' },
  rework: { label: 'Yeniden İşleme', badgeColor: 'blue' },
  returned_vendor: { label: 'Tedarikçiye İade', badgeColor: 'purple' },
  scrapped: { label: 'Hurdaya Ayrıldı', badgeColor: 'rose' },
}

export const QUARANTINE_SOURCE_META: Record<QuarantineSourceType, string> = {
  incoming: 'Mal Kabul (Giriş)',
  production: 'Üretim İçi / Sonu',
  customer_return: 'Müşteri İadesi',
  internal: 'Depo İçi Kontrol',
}

export default class QualityQuarantine extends BaseModel {
  static table = 'quality_quarantines'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'check_id' })
  declare checkId: number | null

  @column({ columnName: 'lot_number' })
  declare lotNumber: string | null

  @column()
  declare quantity: number

  @column({ columnName: 'source_type' })
  declare sourceType: QuarantineSourceType

  @column()
  declare status: QuarantineStatus

  @column()
  declare reason: string

  @column({ columnName: 'usage_decision_by' })
  declare usageDecisionBy: string | null

  @column.dateTime({ columnName: 'usage_decision_at', consume: (v) => safeDateTime(v) })
  declare usageDecisionAt: DateTime | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => QualityCheck, { foreignKey: 'checkId' })
  declare check: BelongsTo<typeof QualityCheck>

  get statusMeta() {
    return QUARANTINE_STATUS_META[this.status] || QUARANTINE_STATUS_META.quarantined
  }

  get sourceLabel(): string {
    return QUARANTINE_SOURCE_META[this.sourceType] || this.sourceType
  }
}

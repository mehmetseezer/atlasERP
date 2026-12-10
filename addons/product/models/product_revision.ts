import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductTemplate from './product_template.ts'

export default class ProductRevision extends BaseModel {
  static table = 'product_revisions'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'revision_code' })
  declare revisionCode: string

  @column()
  declare summary: string

  @column({ columnName: 'change_reason' })
  declare changeReason: string | null

  @column()
  declare status: 'draft' | 'approved' | 'effective' | 'superseded' | string

  @column({ columnName: 'effective_from' })
  declare effectiveFrom: string | null

  @column({ columnName: 'effective_to' })
  declare effectiveTo: string | null

  @column({ columnName: 'snapshot_json' })
  declare snapshotJson: string | null

  @column({ columnName: 'created_by_name' })
  declare createdByName: string | null

  @column({ columnName: 'approved_by_name' })
  declare approvedByName: string | null

  @column.dateTime({ columnName: 'approved_at', consume: (v) => safeDateTime(v) })
  declare approvedAt: DateTime | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>
}

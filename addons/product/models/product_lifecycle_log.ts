import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import { getProductLifecycleMeta } from '../constants.ts'
import ProductTemplate from './product_template.ts'

export default class ProductLifecycleLog extends BaseModel {
  static table = 'product_lifecycle_logs'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'from_stage' })
  declare fromStage: string

  @column({ columnName: 'to_stage' })
  declare toStage: string

  @column()
  declare reason: string | null

  @column({ columnName: 'actor_name' })
  declare actorName: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  get fromMeta() {
    return getProductLifecycleMeta(this.fromStage)
  }

  get toMeta() {
    return getProductLifecycleMeta(this.toStage)
  }
}

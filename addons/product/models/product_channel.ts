import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductTemplate from './product_template.ts'

export default class ProductChannel extends BaseModel {
  static table = 'product_channels'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'channel_code' })
  declare channelCode: string

  @column({ columnName: 'is_published' })
  declare isPublished: boolean

  @column({ columnName: 'channel_title' })
  declare channelTitle: string | null

  @column({ columnName: 'channel_price' })
  declare channelPrice: number | null

  @column.dateTime({ columnName: 'published_at', consume: (v) => safeDateTime(v) })
  declare publishedAt: DateTime | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>
}

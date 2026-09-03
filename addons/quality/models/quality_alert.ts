import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductTemplate from '../../product/models/product_template.ts'

export default class QualityAlert extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'QA-2026-0001'

  @column()
  declare title: string

  @column()
  declare productId: number | null

  @column()
  declare priority: number // 1=Low, 2=Normal, 3=Urgent

  @column()
  declare stage: 'new' | 'in_progress' | 'root_cause' | 'solved'

  @column()
  declare rootCause: string | null

  @column()
  declare actionPlan: string | null

  @column()
  declare author: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, {
    foreignKey: 'productId',
  })
  declare product: BelongsTo<typeof ProductTemplate>
}

import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductTemplate from '../../product/models/product_template.ts'

export default class QualityPoint extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'QCP-2026-0001'

  @column()
  declare title: string

  @column()
  declare productId: number | null

  @column()
  declare operationType: 'receipt' | 'delivery' | 'manufacturing'

  @column()
  declare testType: 'pass_fail' | 'measure' | 'instructions'

  @column()
  declare normValue: string | null

  @column()
  declare toleranceMin: number | null

  @column()
  declare toleranceMax: number | null

  @column()
  declare normUnit: string | null // 'mm', 'kg', '°C', 'bar', '%'

  @column()
  declare frequency: 'all' | 'random' | 'periodic'

  @column()
  declare randomPercentage: number // e.g. 20 (%)

  @column()
  declare team: string // 'IQC', 'IPQC', 'OQC'

  @column()
  declare instructions: string | null

  @column()
  declare active: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, {
    foreignKey: 'productId',
  })
  declare product: BelongsTo<typeof ProductTemplate>
}

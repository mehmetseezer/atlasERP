import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductTemplate from '../../product/models/product_template.ts'
import ManufacturingOrder from '../../mrp/models/manufacturing_order.ts'
import QualityPoint from './quality_point.ts'

export default class QualityCheck extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'QC-2026-0001'

  @column()
  declare pointId: number | null

  @column()
  declare productId: number

  @column()
  declare lotId: number | null

  @column()
  declare moId: number | null

  @column()
  declare title: string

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
  declare normUnit: string | null

  @column()
  declare actualValue: string | null

  @column()
  declare actualMeasure: number | null

  @column()
  declare status: 'none' | 'pass' | 'fail'

  @column()
  declare failureReason: string | null

  @column()
  declare team: string

  @column()
  declare inspectorName: string

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, {
    foreignKey: 'productId',
  })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => ManufacturingOrder, {
    foreignKey: 'moId',
  })
  declare manufacturingOrder: BelongsTo<typeof ManufacturingOrder>

  @belongsTo(() => QualityPoint, {
    foreignKey: 'pointId',
  })
  declare point: BelongsTo<typeof QualityPoint>
}

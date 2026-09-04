import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductTemplate from '../../product/models/product_template.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type QualityOperationType,
  type QualityTestType,
  getQualityOperationTypeMeta,
  getQualityTestTypeMeta,
} from '../constants.ts'

export default class QualityPoint extends BaseModel {
  static table = 'quality_points'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'QCP-2026-0001'

  @column()
  declare title: string

  @column({ columnName: 'product_id' })
  declare productId: number | null

  @column({ columnName: 'operation_type' })
  declare operationType: QualityOperationType

  @column({ columnName: 'test_type' })
  declare testType: QualityTestType

  @column({ columnName: 'norm_value' })
  declare normValue: string | null

  @column({ columnName: 'tolerance_min' })
  declare toleranceMin: number | null

  @column({ columnName: 'tolerance_max' })
  declare toleranceMax: number | null

  @column({ columnName: 'norm_unit' })
  declare normUnit: string | null // 'mm', 'kg', '°C', 'bar', '%'

  @column()
  declare frequency: 'all' | 'random' | 'periodic'

  @column({ columnName: 'random_percentage' })
  declare randomPercentage: number // e.g. 20 (%)

  @column()
  declare team: string // 'IQC', 'IPQC', 'OQC'

  @column()
  declare instructions: string | null

  @column()
  declare active: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, {
    foreignKey: 'productId',
  })
  declare product: BelongsTo<typeof ProductTemplate>

  /**
   * 🏷️ Domain Computed Getters
   */
  get operationTypeMeta() {
    return getQualityOperationTypeMeta(this.operationType)
  }

  get testTypeMeta() {
    return getQualityTestTypeMeta(this.testType)
  }
}

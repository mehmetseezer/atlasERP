import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductTemplate from '../../product/models/product_template.ts'
import ManufacturingOrder from '../../mrp/models/manufacturing_order.ts'
import QualityPoint from './quality_point.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type QualityOperationType,
  type QualityTestType,
  type QualityCheckStatus,
  getQualityOperationTypeMeta,
  getQualityTestTypeMeta,
  getQualityCheckStatusMeta,
} from '../constants.ts'

export default class QualityCheck extends BaseModel {
  static table = 'quality_checks'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'QC-2026-0001'

  @column({ columnName: 'point_id' })
  declare pointId: number | null

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'lot_id' })
  declare lotId: number | null

  @column({ columnName: 'mo_id' })
  declare moId: number | null

  @column({ columnName: 'workcenter_id' })
  declare workcenterId: number | null

  @column()
  declare title: string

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
  declare normUnit: string | null

  @column({ columnName: 'actual_value' })
  declare actualValue: string | null

  @column({ columnName: 'actual_measure' })
  declare actualMeasure: number | null

  @column()
  declare status: QualityCheckStatus

  @column({ columnName: 'failure_reason' })
  declare failureReason: string | null

  @column()
  declare team: string

  @column({ columnName: 'inspector_name' })
  declare inspectorName: string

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

  @belongsTo(() => ManufacturingOrder, {
    foreignKey: 'moId',
  })
  declare manufacturingOrder: BelongsTo<typeof ManufacturingOrder>

  @belongsTo(() => QualityPoint, {
    foreignKey: 'pointId',
  })
  declare point: BelongsTo<typeof QualityPoint>

  /**
   * 🏷️ Domain Computed Getters
   */
  get statusMeta() {
    return getQualityCheckStatusMeta(this.status)
  }

  get operationTypeMeta() {
    return getQualityOperationTypeMeta(this.operationType)
  }

  get testTypeMeta() {
    return getQualityTestTypeMeta(this.testType)
  }

  get isPending(): boolean {
    return this.status === 'none'
  }

  get isPassed(): boolean {
    return this.status === 'pass'
  }

  get isFailed(): boolean {
    return this.status === 'fail'
  }
}

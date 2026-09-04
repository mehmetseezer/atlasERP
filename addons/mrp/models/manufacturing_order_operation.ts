import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type OperationStatus,
  getOperationStatusMeta,
} from '../constants.ts'
import ManufacturingOrder from './manufacturing_order.ts'
import MrpWorkcenter from './mrp_workcenter.ts'

export default class ManufacturingOrderOperation extends BaseModel {
  static table = 'manufacturing_order_operations'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'mo_id' })
  declare moId: number

  @column({ columnName: 'workcenter_id' })
  declare workcenterId: number

  @column()
  declare name: string

  @column()
  declare sequence: number

  @column({ columnName: 'planned_duration' })
  declare plannedDuration: number

  @column({ columnName: 'actual_duration' })
  declare actualDuration: number

  @column()
  declare status: OperationStatus

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ManufacturingOrder, {
    foreignKey: 'moId',
  })
  declare order: BelongsTo<typeof ManufacturingOrder>

  @belongsTo(() => MrpWorkcenter, {
    foreignKey: 'workcenterId',
  })
  declare workcenter: BelongsTo<typeof MrpWorkcenter>

  /**
   * 🏷️ Operasyon Statü Meta
   */
  get statusMeta() {
    return getOperationStatusMeta(this.status)
  }

  /**
   * ✅ Operasyon bitti mi?
   */
  get isDone(): boolean {
    return this.status === 'done'
  }
}

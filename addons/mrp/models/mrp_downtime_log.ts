import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import MrpWorkcenter from './mrp_workcenter.ts'
import ManufacturingOrderOperation from './manufacturing_order_operation.ts'

export type DowntimeCategory = 'unplanned' | 'planned' | 'changeover' | 'material_wait'

export default class MrpDowntimeLog extends BaseModel {
  static table = 'mrp_downtime_logs'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'workcenter_id' })
  declare workcenterId: number

  @column({ columnName: 'mo_operation_id' })
  declare moOperationId: number | null

  @column()
  declare category: DowntimeCategory

  @column({ columnName: 'reason_code' })
  declare reasonCode: string

  @column({ columnName: 'duration_minutes' })
  declare durationMinutes: number

  @column({ columnName: 'occurred_on' })
  declare occurredOn: string

  @column({ columnName: 'recorded_by' })
  declare recordedBy: string | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => MrpWorkcenter, { foreignKey: 'workcenterId' })
  declare workcenter: BelongsTo<typeof MrpWorkcenter>

  @belongsTo(() => ManufacturingOrderOperation, { foreignKey: 'moOperationId' })
  declare operation: BelongsTo<typeof ManufacturingOrderOperation>
}

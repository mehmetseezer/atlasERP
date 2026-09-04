import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Bom from './bom.ts'
import MrpWorkcenter from './mrp_workcenter.ts'

export default class BomOperation extends BaseModel {
  static table = 'bom_operations'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'bom_id' })
  declare bomId: number

  @column({ columnName: 'workcenter_id' })
  declare workcenterId: number

  @column()
  declare name: string

  @column()
  declare sequence: number

  @column({ columnName: 'duration_minutes' })
  declare durationMinutes: number

  @column()
  declare description: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Bom, { foreignKey: 'bomId' })
  declare bom: BelongsTo<typeof Bom>

  @belongsTo(() => MrpWorkcenter, { foreignKey: 'workcenterId' })
  declare workcenter: BelongsTo<typeof MrpWorkcenter>
}

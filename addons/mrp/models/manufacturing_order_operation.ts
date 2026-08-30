import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ManufacturingOrder from './manufacturing_order.ts'
import MrpWorkcenter from './mrp_workcenter.ts'

export default class ManufacturingOrderOperation extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare moId: number

  @column()
  declare workcenterId: number

  @column()
  declare name: string

  @column()
  declare sequence: number

  @column()
  declare plannedDuration: number

  @column()
  declare actualDuration: number

  @column()
  declare status: string // 'pending', 'in_progress', 'done'

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => ManufacturingOrder, {
    foreignKey: 'moId',
  })
  declare order: BelongsTo<typeof ManufacturingOrder>

  @belongsTo(() => MrpWorkcenter, {
    foreignKey: 'workcenterId',
  })
  declare workcenter: BelongsTo<typeof MrpWorkcenter>
}

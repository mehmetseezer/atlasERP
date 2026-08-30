import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Bom from './bom.ts'
import MrpWorkcenter from './mrp_workcenter.ts'

export default class BomOperation extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare bomId: number

  @column()
  declare workcenterId: number

  @column()
  declare name: string

  @column()
  declare sequence: number

  @column()
  declare durationMinutes: number

  @column()
  declare description: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Bom, {
    foreignKey: 'bomId',
  })
  declare bom: BelongsTo<typeof Bom>

  @belongsTo(() => MrpWorkcenter, {
    foreignKey: 'workcenterId',
  })
  declare workcenter: BelongsTo<typeof MrpWorkcenter>
}

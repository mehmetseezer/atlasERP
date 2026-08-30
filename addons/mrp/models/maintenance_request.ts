import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import MrpWorkcenter from './mrp_workcenter.ts'

export default class MaintenanceRequest extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'MNT-2026-0001'

  @column()
  declare name: string

  @column()
  declare workcenterId: number | null

  @column()
  declare maintenanceType: 'corrective' | 'preventive'

  @column()
  declare technicianName: string

  @column()
  declare requestDate: string

  @column()
  declare scheduleDate: string | null

  @column()
  declare priority: number // 1=Low, 2=Normal, 3=High

  @column()
  declare durationHours: number

  @column()
  declare stage: 'new' | 'in_progress' | 'repaired' | 'scrap'

  @column()
  declare description: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => MrpWorkcenter, {
    foreignKey: 'workcenterId',
  })
  declare workcenter: BelongsTo<typeof MrpWorkcenter>
}

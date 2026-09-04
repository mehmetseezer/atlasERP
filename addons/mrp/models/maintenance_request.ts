import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type MaintenanceType,
  type MaintenanceStage,
  type MaintenancePriority,
  getMaintenanceStageMeta,
  getMaintenancePriorityMeta,
  getMaintenanceTypeMeta,
} from '../constants.ts'
import MrpWorkcenter from './mrp_workcenter.ts'

export default class MaintenanceRequest extends BaseModel {
  static table = 'maintenance_requests'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'MNT-2026-0001'

  @column()
  declare name: string

  @column({ columnName: 'workcenter_id' })
  declare workcenterId: number | null

  @column({ columnName: 'maintenance_type' })
  declare maintenanceType: MaintenanceType

  @column({ columnName: 'technician_name' })
  declare technicianName: string

  @column({ columnName: 'request_date' })
  declare requestDate: string

  @column({ columnName: 'schedule_date' })
  declare scheduleDate: string | null

  @column()
  declare priority: number // 1=Low, 2=Normal, 3=High, 4=Urgent

  @column({ columnName: 'duration_hours' })
  declare durationHours: number

  @column()
  declare stage: MaintenanceStage

  @column()
  declare description: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => MrpWorkcenter, {
    foreignKey: 'workcenterId',
  })
  declare workcenter: BelongsTo<typeof MrpWorkcenter>

  /**
   * 🏷️ Aşama Meta Bilgisi (SSOT)
   */
  get stageMeta() {
    return getMaintenanceStageMeta(this.stage)
  }

  /**
   * ⚡ Öncelik Meta Bilgisi (SSOT)
   */
  get priorityMeta() {
    return getMaintenancePriorityMeta(this.priority)
  }

  /**
   * 🛠️ Bakım Türü Meta Bilgisi (SSOT)
   */
  get typeMeta() {
    return getMaintenanceTypeMeta(this.maintenanceType)
  }

  /**
   * ✅ Bakım/onarım tamamlandı mı?
   */
  get isResolved(): boolean {
    return this.stageMeta.isResolved
  }
}

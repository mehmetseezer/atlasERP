import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import BomOperation from './bom_operation.ts'
import ManufacturingOrderOperation from './manufacturing_order_operation.ts'
import MaintenanceRequest from './maintenance_request.ts'

export default class MrpWorkcenter extends BaseModel {
  static table = 'mrp_workcenters'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string

  @column()
  declare name: string

  @column({ columnName: 'cost_per_hour' })
  declare costPerHour: number

  @column()
  declare capacity: number

  @column({ columnName: 'time_efficiency' })
  declare timeEfficiency: number

  @column({ columnName: 'is_active' })
  declare isActive: boolean

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @hasMany(() => BomOperation, {
    foreignKey: 'workcenterId',
  })
  declare operations: HasMany<typeof BomOperation>

  @hasMany(() => ManufacturingOrderOperation, {
    foreignKey: 'workcenterId',
  })
  declare moOperations: HasMany<typeof ManufacturingOrderOperation>

  @hasMany(() => MaintenanceRequest, {
    foreignKey: 'workcenterId',
  })
  declare maintenanceRequests: HasMany<typeof MaintenanceRequest>

  /**
   * 💰 Saatlik Maliyet Formatı
   */
  get formattedCostPerHour(): string {
    return `₺${Number(this.costPerHour || 0).toLocaleString('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
  }

  /**
   * ⚡ Efektif Kapasite Katsayısı (Kapasite x Verimlilik %)
   */
  get effectiveCapacity(): number {
    const cap = Number(this.capacity) || 1
    const eff = Number(this.timeEfficiency) || 100
    return Number(((cap * eff) / 100).toFixed(2))
  }
}

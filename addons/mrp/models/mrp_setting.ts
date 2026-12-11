import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class MrpSetting extends BaseModel {
  static table = 'mrp_settings'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'order_prefix' })
  declare orderPrefix: string

  @column({ columnName: 'bom_prefix' })
  declare bomPrefix: string

  @column({ columnName: 'auto_consume' })
  declare autoConsume: boolean

  @column({ columnName: 'auto_reserve_materials' })
  declare autoReserveMaterials: boolean

  @column({ columnName: 'enforce_quality_gate' })
  declare enforceQualityGate: boolean

  @column({ columnName: 'allow_negative_consumption' })
  declare allowNegativeConsumption: boolean

  @column({ columnName: 'standard_oee_target' })
  declare standardOeeTarget: number

  @column({ columnName: 'shift_hours' })
  declare shiftHours: number

  @column({ columnName: 'shifts_per_day' })
  declare shiftsPerDay: number

  @column({ columnName: 'planning_horizon_days' })
  declare planningHorizonDays: number

  @column({ columnName: 'default_scrap_allowance_pct' })
  declare defaultScrapAllowancePct: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

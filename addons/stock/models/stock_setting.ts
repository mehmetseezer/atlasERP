import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class StockSetting extends BaseModel {
  static table = 'stock_settings'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'valuation_method' })
  declare valuationMethod: 'avco' | 'fifo' | 'standard'

  @column({ columnName: 'allow_negative_stock' })
  declare allowNegativeStock: boolean

  @column({ columnName: 'auto_confirm_movements' })
  declare autoConfirmMovements: boolean

  @column({ columnName: 'auto_reserve_on_sale' })
  declare autoReserveOnSale: boolean

  @column({ columnName: 'track_lots' })
  declare trackLots: boolean

  @column({ columnName: 'track_expiration' })
  declare trackExpiration: boolean

  @column({ columnName: 'alert_days_before_expiry' })
  declare alertDaysBeforeExpiry: number

  @column({ columnName: 'cycle_count_tolerance_pct' })
  declare cycleCountTolerancePct: number

  @column({ columnName: 'inbound_steps' })
  declare inboundSteps: number

  @column({ columnName: 'outbound_steps' })
  declare outboundSteps: number

  @column({ columnName: 'default_location' })
  declare defaultLocation: string

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

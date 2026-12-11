import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class QualitySetting extends BaseModel {
  static table = 'quality_settings'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'check_prefix' })
  declare checkPrefix: string

  @column({ columnName: 'alert_prefix' })
  declare alertPrefix: string

  @column({ columnName: 'quarantine_prefix' })
  declare quarantinePrefix: string

  @column({ columnName: 'default_aql_level' })
  declare defaultAqlLevel: string

  @column({ columnName: 'auto_quarantine_on_fail' })
  declare autoQuarantineOnFail: boolean

  @column({ columnName: 'auto_ncr_on_fail' })
  declare autoNcrOnFail: boolean

  @column({ columnName: 'block_mrp_on_open_ncr' })
  declare blockMrpOnOpenNcr: boolean

  @column({ columnName: 'target_fpy_pct' })
  declare targetFpyPct: number

  @column({ columnName: 'calibration_alert_days' })
  declare calibrationAlertDays: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

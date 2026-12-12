import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class ProjectSetting extends BaseModel {
  static table = 'project_settings'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'project_code_prefix' })
  declare projectCodePrefix: string

  @column({ columnName: 'default_hourly_rate' })
  declare defaultHourlyRate: number

  @column({ columnName: 'default_billing_type' })
  declare defaultBillingType: 'time_and_material' | 'fixed_price' | 'non_billable'

  @column({ columnName: 'target_utilization_pct' })
  declare targetUtilizationPct: number

  @column({ columnName: 'weekly_capacity_hours' })
  declare weeklyCapacityHours: number

  @column({ columnName: 'budget_warning_threshold_pct' })
  declare budgetWarningThresholdPct: number

  @column({ columnName: 'enable_time_tracking' })
  declare enableTimeTracking: boolean

  @column({ columnName: 'require_timesheet_approval' })
  declare requireTimesheetApproval: boolean

  @column({ columnName: 'auto_create_from_sales' })
  declare autoCreateFromSales: boolean

  @column({ columnName: 'enable_deadline_alerts' })
  declare enableDeadlineAlerts: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

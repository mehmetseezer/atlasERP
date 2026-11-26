import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class HrSetting extends BaseModel {
  static table = 'hr_settings'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @column({ columnName: 'default_annual_leave_days' })
  declare defaultAnnualLeaveDays: number

  @column({ columnName: 'probation_months' })
  declare probationMonths: number

  @column({ columnName: 'weekly_work_hours' })
  declare weeklyWorkHours: number

  @column({ columnName: 'overtime_multiplier' })
  declare overtimeMultiplier: number

  @column({ columnName: 'require_manager_approval', consume: (v) => Boolean(v) })
  declare requireManagerApproval: boolean

  @column({ columnName: 'auto_notify_applicant', consume: (v) => Boolean(v) })
  declare autoNotifyApplicant: boolean

  @column({ columnName: 'custom_field_schema' })
  declare customFieldSchema: string | null

  @column({ columnName: 'feature_toggles' })
  declare featureToggles: string | null

  @column({ columnName: 'sgk_employee_rate' })
  declare sgkEmployeeRate: number

  @column({ columnName: 'unemployment_employee_rate' })
  declare unemploymentEmployeeRate: number

  @column({ columnName: 'income_tax_rate' })
  declare incomeTaxRate: number

  @column({ columnName: 'stamp_tax_rate' })
  declare stampTaxRate: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}

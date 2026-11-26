import HrSetting from '../models/hr_setting.ts'
import { DEFAULT_HR_CONFIG, type HrConfig } from '../constants.ts'

export interface EnterpriseHrConfig extends HrConfig {
  overtimeMultiplier: number
  customFieldSchema: Array<{ key: string; label: string; type: 'text' | 'number' | 'date' }>
}

/**
 * Persistent HR configuration service backed by `hr_settings` table.
 */
class HrSettingsService {
  async getConfig(companyId: number | null = null): Promise<EnterpriseHrConfig> {
    let row = await HrSetting.query()
      .where((q) => {
        if (companyId) {
          q.where('company_id', companyId)
        } else {
          q.whereNull('company_id')
        }
      })
      .first()

    if (!row && companyId) {
      row = await HrSetting.query().whereNull('company_id').first()
    }

    if (!row) {
      return {
        ...DEFAULT_HR_CONFIG,
        overtimeMultiplier: 1.5,
        customFieldSchema: [],
      }
    }

    let customFieldSchema: EnterpriseHrConfig['customFieldSchema'] = []
    if (row.customFieldSchema) {
      try {
        const parsed = JSON.parse(row.customFieldSchema)
        if (Array.isArray(parsed)) customFieldSchema = parsed
      } catch {
        customFieldSchema = []
      }
    }

    return {
      defaultAnnualLeaveDays:
        Number(row.defaultAnnualLeaveDays) || DEFAULT_HR_CONFIG.defaultAnnualLeaveDays,
      probationMonths: Number(row.probationMonths) || DEFAULT_HR_CONFIG.probationMonths,
      weeklyWorkHours: Number(row.weeklyWorkHours) || DEFAULT_HR_CONFIG.weeklyWorkHours,
      overtimeMultiplier: Number(row.overtimeMultiplier) || 1.5,
      requireManagerApproval: Boolean(row.requireManagerApproval),
      autoNotifyApplicant: Boolean(row.autoNotifyApplicant),
      customFieldSchema,
    }
  }

  async updateConfig(
    input: Partial<EnterpriseHrConfig>,
    companyId: number | null = null
  ): Promise<EnterpriseHrConfig> {
    let row = await HrSetting.query()
      .where((q) => {
        if (companyId) {
          q.where('company_id', companyId)
        } else {
          q.whereNull('company_id')
        }
      })
      .first()

    if (!row) {
      row = new HrSetting()
      row.companyId = companyId
      row.defaultAnnualLeaveDays = DEFAULT_HR_CONFIG.defaultAnnualLeaveDays
      row.probationMonths = DEFAULT_HR_CONFIG.probationMonths
      row.weeklyWorkHours = DEFAULT_HR_CONFIG.weeklyWorkHours
      row.overtimeMultiplier = 1.5
      row.requireManagerApproval = DEFAULT_HR_CONFIG.requireManagerApproval
      row.autoNotifyApplicant = DEFAULT_HR_CONFIG.autoNotifyApplicant
    }

    if (input.defaultAnnualLeaveDays !== undefined && input.defaultAnnualLeaveDays > 0) {
      row.defaultAnnualLeaveDays = Math.min(365, Math.round(input.defaultAnnualLeaveDays))
    }
    if (input.probationMonths !== undefined && input.probationMonths >= 0) {
      row.probationMonths = Math.min(24, Math.round(input.probationMonths))
    }
    if (input.weeklyWorkHours !== undefined && input.weeklyWorkHours > 0) {
      row.weeklyWorkHours = Math.min(80, Math.round(input.weeklyWorkHours))
    }
    if (input.overtimeMultiplier !== undefined && input.overtimeMultiplier >= 1) {
      row.overtimeMultiplier = Math.min(5, Number(input.overtimeMultiplier))
    }
    if (input.requireManagerApproval !== undefined) {
      row.requireManagerApproval = Boolean(input.requireManagerApproval)
    }
    if (input.autoNotifyApplicant !== undefined) {
      row.autoNotifyApplicant = Boolean(input.autoNotifyApplicant)
    }
    if (input.customFieldSchema !== undefined) {
      row.customFieldSchema = JSON.stringify(input.customFieldSchema)
    }

    await row.save()
    return this.getConfig(companyId)
  }
}

export const hrSettingsService = new HrSettingsService()
export default hrSettingsService

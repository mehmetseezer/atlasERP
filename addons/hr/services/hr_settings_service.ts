import HrSetting from '../models/hr_setting.ts'
import { DEFAULT_HR_CONFIG, type HrConfig } from '../constants.ts'

export interface HrFeatureToggles {
  shifts: boolean
  lms: boolean
  okr: boolean
  assets: boolean
  discipline: boolean
  advances: boolean
  benefits: boolean
  selfService: boolean
  announcements: boolean
  requests: boolean
  documents: boolean
  contracts: boolean
}

export const DEFAULT_HR_FEATURE_TOGGLES: HrFeatureToggles = {
  shifts: true,
  lms: true,
  okr: true,
  assets: true,
  discipline: true,
  advances: true,
  benefits: true,
  selfService: true,
  announcements: true,
  requests: true,
  documents: true,
  contracts: true,
}

export interface EnterpriseHrConfig extends HrConfig {
  overtimeMultiplier: number
  sgkEmployeeRate: number
  unemploymentEmployeeRate: number
  incomeTaxRate: number
  stampTaxRate: number
  featureToggles: HrFeatureToggles
  customFieldSchema: Array<{ key: string; label: string; type: 'text' | 'number' | 'date' }>
}

/**
 * Persistent HR configuration service backed by `hr_settings` table.
 * Supports SME-to-Enterprise scalability via feature toggles, configurable
 * statutory tax rates, and dynamic custom employee field definitions.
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
        sgkEmployeeRate: 14.0,
        unemploymentEmployeeRate: 1.0,
        incomeTaxRate: 15.0,
        stampTaxRate: 0.759,
        featureToggles: { ...DEFAULT_HR_FEATURE_TOGGLES },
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

    let featureToggles: HrFeatureToggles = { ...DEFAULT_HR_FEATURE_TOGGLES }
    if (row.featureToggles) {
      try {
        const parsed = JSON.parse(row.featureToggles)
        if (parsed && typeof parsed === 'object') {
          featureToggles = { ...DEFAULT_HR_FEATURE_TOGGLES, ...parsed }
        }
      } catch {
        featureToggles = { ...DEFAULT_HR_FEATURE_TOGGLES }
      }
    }

    return {
      defaultAnnualLeaveDays:
        Number(row.defaultAnnualLeaveDays) || DEFAULT_HR_CONFIG.defaultAnnualLeaveDays,
      probationMonths: Number(row.probationMonths) || DEFAULT_HR_CONFIG.probationMonths,
      weeklyWorkHours: Number(row.weeklyWorkHours) || DEFAULT_HR_CONFIG.weeklyWorkHours,
      overtimeMultiplier: Number(row.overtimeMultiplier) || 1.5,
      sgkEmployeeRate: row.sgkEmployeeRate !== undefined ? Number(row.sgkEmployeeRate) : 14.0,
      unemploymentEmployeeRate:
        row.unemploymentEmployeeRate !== undefined ? Number(row.unemploymentEmployeeRate) : 1.0,
      incomeTaxRate: row.incomeTaxRate !== undefined ? Number(row.incomeTaxRate) : 15.0,
      stampTaxRate: row.stampTaxRate !== undefined ? Number(row.stampTaxRate) : 0.759,
      requireManagerApproval: Boolean(row.requireManagerApproval),
      autoNotifyApplicant: Boolean(row.autoNotifyApplicant),
      featureToggles,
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
      row.sgkEmployeeRate = 14.0
      row.unemploymentEmployeeRate = 1.0
      row.incomeTaxRate = 15.0
      row.stampTaxRate = 0.759
      row.requireManagerApproval = DEFAULT_HR_CONFIG.requireManagerApproval
      row.autoNotifyApplicant = DEFAULT_HR_CONFIG.autoNotifyApplicant
      row.featureToggles = JSON.stringify(DEFAULT_HR_FEATURE_TOGGLES)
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
    if (input.sgkEmployeeRate !== undefined && input.sgkEmployeeRate >= 0) {
      row.sgkEmployeeRate = Math.min(50, Number(input.sgkEmployeeRate))
    }
    if (input.unemploymentEmployeeRate !== undefined && input.unemploymentEmployeeRate >= 0) {
      row.unemploymentEmployeeRate = Math.min(20, Number(input.unemploymentEmployeeRate))
    }
    if (input.incomeTaxRate !== undefined && input.incomeTaxRate >= 0) {
      row.incomeTaxRate = Math.min(50, Number(input.incomeTaxRate))
    }
    if (input.stampTaxRate !== undefined && input.stampTaxRate >= 0) {
      row.stampTaxRate = Math.min(10, Number(input.stampTaxRate))
    }
    if (input.requireManagerApproval !== undefined) {
      row.requireManagerApproval = Boolean(input.requireManagerApproval)
    }
    if (input.autoNotifyApplicant !== undefined) {
      row.autoNotifyApplicant = Boolean(input.autoNotifyApplicant)
    }
    if (input.featureToggles !== undefined) {
      row.featureToggles = JSON.stringify({
        ...DEFAULT_HR_FEATURE_TOGGLES,
        ...input.featureToggles,
      })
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

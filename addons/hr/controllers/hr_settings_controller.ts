import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import hrSettingsService, { type HrFeatureToggles } from '../services/hr_settings_service.ts'

export default class HrSettingsController {
  /**
   * İnsan Kaynakları modülü kalıcı konfigürasyon sayfası
   */
  async index({ view, request, activeCompanyId }: HttpContext) {
    const config = await hrSettingsService.getConfig(activeCompanyId ?? null)
    const currentTab = request.input('tab', 'leaves')

    return view.render('hr::settings', { config, currentTab })
  }

  /**
   * İnsan Kaynakları ayarlarını veritabanına kalıcı olarak güncelle
   */
  async update({ request, response, session, activeCompanyId }: HttpContext) {
    const tab = request.input('tab') || 'leaves'
    const isChecked = (field: string): boolean => {
      const v = request.input(field)
      return v === 'on' || v === 'true' || v === true || v === '1'
    }

    const payload: Record<string, any> = {}

    if (tab === 'leaves') {
      payload.defaultAnnualLeaveDays = Number(request.input('annual_leave_days')) || undefined
      payload.weeklyWorkHours = Number(request.input('weekly_work_hours')) || undefined
      payload.overtimeMultiplier = Number(request.input('overtime_multiplier')) || undefined
      payload.requireManagerApproval = isChecked('require_manager_approval')
    } else if (tab === 'recruitment') {
      if (request.input('probation_months') !== undefined) {
        payload.probationMonths = Number(request.input('probation_months'))
      }
      payload.autoNotifyApplicant = isChecked('auto_notify_applicant')
    } else if (tab === 'modules') {
      const toggles: HrFeatureToggles = {
        shifts: isChecked('toggle_shifts'),
        lms: isChecked('toggle_lms'),
        okr: isChecked('toggle_okr'),
        assets: isChecked('toggle_assets'),
        discipline: isChecked('toggle_discipline'),
        advances: isChecked('toggle_advances'),
        benefits: isChecked('toggle_benefits'),
        selfService: isChecked('toggle_self_service'),
        announcements: isChecked('toggle_announcements'),
        requests: isChecked('toggle_requests'),
        documents: isChecked('toggle_documents'),
        contracts: isChecked('toggle_contracts'),
      }
      payload.featureToggles = toggles
    } else if (tab === 'payroll_custom') {
      if (request.input('sgk_employee_rate') !== undefined) {
        payload.sgkEmployeeRate = Number(request.input('sgk_employee_rate'))
      }
      if (request.input('unemployment_employee_rate') !== undefined) {
        payload.unemploymentEmployeeRate = Number(request.input('unemployment_employee_rate'))
      }
      if (request.input('income_tax_rate') !== undefined) {
        payload.incomeTaxRate = Number(request.input('income_tax_rate'))
      }
      if (request.input('stamp_tax_rate') !== undefined) {
        payload.stampTaxRate = Number(request.input('stamp_tax_rate'))
      }

      const rawCustomFields = (request.input('custom_fields_lines') || '').trim()
      if (rawCustomFields !== undefined) {
        const schema: Array<{ key: string; label: string; type: 'text' | 'number' | 'date' }> = []
        for (const line of rawCustomFields.split('\n')) {
          const trimmed = line.trim()
          if (!trimmed) continue
          const [rawKey, rawLabel, rawType] = trimmed.split('|').map((s: string) => s.trim())
          if (!rawKey || !rawLabel) continue
          const safeKey = rawKey.toLowerCase().replace(/[^a-z0-9_]/g, '_')
          const type = rawType === 'number' || rawType === 'date' ? rawType : 'text'
          schema.push({ key: safeKey, label: rawLabel, type })
        }
        payload.customFieldSchema = schema
      }
    }

    const updated = await hrSettingsService.updateConfig(payload, activeCompanyId ?? null)

    await audit.log({
      module: 'hr',
      action: 'Ayar Güncellendi',
      summary: `İnsan Kaynakları (${tab}) parametreleri kalıcı olarak güncellendi.`,
      details: `Yıllık İzin: ${updated.defaultAnnualLeaveDays} gün, Haftalık: ${updated.weeklyWorkHours}s, Mesai: ${updated.overtimeMultiplier}x`,
      entityType: 'settings',
    })

    session.flash('success', 'İnsan Kaynakları yapılandırması başarıyla kaydedildi.')
    return response.redirect(`/hr/settings?tab=${tab}`)
  }
}

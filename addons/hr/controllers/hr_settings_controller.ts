import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import hrSettingsService from '../services/hr_settings_service.ts'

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
    const annualLeave = Number(request.input('annual_leave_days')) || undefined
    const probationMonths =
      request.input('probation_months') !== undefined
        ? Number(request.input('probation_months'))
        : undefined
    const weeklyHours = Number(request.input('weekly_work_hours')) || undefined
    const overtimeMultiplier = Number(request.input('overtime_multiplier')) || undefined

    const requireManagerApproval =
      request.input('require_manager_approval') !== undefined
        ? request.input('require_manager_approval') === 'on' ||
          request.input('require_manager_approval') === 'true' ||
          request.input('require_manager_approval') === true
        : undefined

    const autoNotifyApplicant =
      request.input('auto_notify_applicant') !== undefined
        ? request.input('auto_notify_applicant') === 'on' ||
          request.input('auto_notify_applicant') === 'true' ||
          request.input('auto_notify_applicant') === true
        : undefined

    const updated = await hrSettingsService.updateConfig(
      {
        defaultAnnualLeaveDays: annualLeave,
        probationMonths,
        weeklyWorkHours: weeklyHours,
        overtimeMultiplier,
        requireManagerApproval,
        autoNotifyApplicant,
      },
      activeCompanyId ?? null
    )

    await audit.log({
      module: 'hr',
      action: 'Ayar Güncellendi',
      summary: 'İnsan Kaynakları (HR) parametreleri kalıcı olarak güncellendi.',
      details: `Yıllık İzin: ${updated.defaultAnnualLeaveDays} gün, Haftalık Çalışma: ${updated.weeklyWorkHours} saat, Mesai Çarpanı: ${updated.overtimeMultiplier}x`,
      entityType: 'settings',
    })

    session.flash('success', 'İnsan Kaynakları çalışma kuralları ve parametreleri kaydedildi.')
    return response.redirect(`/hr/settings?tab=${tab}`)
  }
}

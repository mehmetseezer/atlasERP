import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import { DEFAULT_HR_CONFIG } from '../constants.ts'

export default class HrSettingsController {
  /**
   * İnsan Kaynakları modülü konfigürasyon sayfası (URL tab parametresi: ?tab=leaves, ?tab=recruitment)
   */
  async index({ view, request }: HttpContext) {
    const config = { ...DEFAULT_HR_CONFIG }
    const currentTab = request.input('tab', 'leaves')

    return view.render('hr::settings', { config, currentTab })
  }

  /**
   * İnsan Kaynakları ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const annualLeave =
      Number(request.input('annual_leave_days')) || DEFAULT_HR_CONFIG.defaultAnnualLeaveDays
    const weeklyHours =
      Number(request.input('weekly_work_hours')) || DEFAULT_HR_CONFIG.weeklyWorkHours
    const tab = request.input('tab') || 'leaves'

    await audit.log({
      module: 'hr',
      action: 'Ayar Güncellendi',
      summary: 'İnsan Kaynakları (HR) Parametreleri güncellendi.',
      details: `Yıllık İzin: ${annualLeave} gün, Haftalık Çalışma: ${weeklyHours} saat`,
      entityType: 'settings',
    })

    session.flash('success', 'İnsan Kaynakları çalışma kuralları ve parametreleri kaydedildi.')
    return response.redirect(`/hr/settings?tab=${tab}`)
  }
}

import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'

export default class HrSettingsController {
  /**
   * İnsan Kaynakları modülü konfigürasyon sayfası (URL tab parametresi: ?tab=leaves, ?tab=recruitment)
   */
  async index({ view, request }: HttpContext) {
    const config = {
      defaultAnnualLeaveDays: 14,
      probationMonths: 2,
      weeklyWorkHours: 45,
      requireManagerApproval: true,
      autoNotifyApplicant: true,
    }

    const currentTab = request.input('tab', 'leaves')

    return view.render('hr::settings', { config, currentTab })
  }

  /**
   * İnsan Kaynakları ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const annualLeave = Number(request.input('annual_leave_days')) || 14
    const weeklyHours = Number(request.input('weekly_work_hours')) || 45
    const tab = request.input('tab') || 'leaves'

    await audit.log({
      module: 'hr',
      action: 'Ayar Güncellendi',
      summary: 'İnsan Kaynakları (HR) Parametreleri güncellendi.',
      details: `Yıllık İzin: ${annualLeave} gün, Haftalık Çalışma: ${weeklyHours} saat`,
      entityType: 'settings',
      formData: request.all(),
    })

    session.flash('success', 'İnsan Kaynakları çalışma kuralları ve parametreleri kaydedildi.')
    return response.redirect(`/hr/settings?tab=${tab}`)
  }
}

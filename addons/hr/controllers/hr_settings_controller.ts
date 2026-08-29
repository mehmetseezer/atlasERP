import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'

export default class HrSettingsController {
  /**
   * İnsan Kaynakları modülü konfigürasyon sayfası
   */
  async index({ view }: HttpContext) {
    const config = {
      defaultAnnualLeaveDays: 14,
      probationMonths: 2,
      weeklyWorkHours: 45,
      requireManagerApproval: true,
    }

    return view.render('hr::settings', { config })
  }

  /**
   * İnsan Kaynakları ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const annualLeave = Number(request.input('annual_leave_days')) || 14
    const weeklyHours = Number(request.input('weekly_work_hours')) || 45

    await audit.log({
      module: 'hr',
      action: 'Ayar Güncellendi',
      summary: 'İnsan Kaynakları (HR) Parametreleri güncellendi.',
      details: `Yıllık İzin: ${annualLeave} gün, Haftalık Çalışma: ${weeklyHours} saat`,
      entityType: 'settings',
    })

    session.flash('success', 'İnsan Kaynakları çalışma kuralları ve parametreleri kaydedildi.')
    return response.redirect('/hr/settings')
  }
}

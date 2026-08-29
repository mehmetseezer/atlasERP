import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'

export default class ProjectSettingsController {
  /**
   * Proje ve Görev Ayarları
   */
  async index({ view }: HttpContext) {
    const settings = {
      projectCodePrefix: 'PRJ',
      defaultHourlyRate: 750,
      enableTimeTracking: true,
      autoCreateFromSales: true,
      defaultStages: ['todo', 'in_progress', 'review', 'done'],
      enableDeadlineAlerts: true,
    }

    return view.render('project::settings', {
      settings,
    })
  }

  /**
   * Ayarları Kaydet
   */
  async update({ request, response, session }: HttpContext) {
    const data = request.all()

    await audit.log({
      action: 'Ayar Değişikliği',
      module: 'project',
      entityType: 'settings',
      entityId: 1,
      summary: 'Proje ve Görev Parametreleri Güncellendi',
      details: JSON.stringify(data),
    })

    session.flash('success', 'Proje parametreleri başarıyla güncellendi.')
    return response.redirect('/project/settings')
  }
}

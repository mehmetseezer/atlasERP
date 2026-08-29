import type { HttpContext } from '@adonisjs/core/http'
import AuditLog from '../../base/models/audit_log.ts'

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

    await AuditLog.log({
      action: 'update',
      module: 'project_settings',
      recordId: 1,
      description: 'Proje ve Görev Ayarları Güncellendi',
      details: JSON.stringify(data),
    })

    session.flash('success', 'Proje parametreleri başarıyla güncellendi.')
    return response.redirect('/project/settings')
  }
}

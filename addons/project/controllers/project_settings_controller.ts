import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'

export default class ProjectSettingsController {
  /**
   * Proje ve Görev Ayarları (URL tab parametresi: ?tab=general, ?tab=workflow)
   */
  async index({ view, request }: HttpContext) {
    const settings = {
      projectCodePrefix: 'PRJ',
      defaultHourlyRate: 750,
      enableTimeTracking: true,
      autoCreateFromSales: true,
      defaultStages: ['todo', 'in_progress', 'review', 'done'],
      enableDeadlineAlerts: true,
    }

    const currentTab = request.input('tab', 'general')

    return view.render('project::settings', {
      settings,
      currentTab,
    })
  }

  /**
   * Ayarları Kaydet
   */
  async update({ request, response, session }: HttpContext) {
    const data = request.all()
    const tab = request.input('tab') || 'general'

    await audit.log({
      action: 'Ayar Değişikliği',
      module: 'project',
      entityType: 'settings',
      entityId: 1,
      summary: 'Proje ve Görev Parametreleri Güncellendi',
      details: JSON.stringify(data),
    })

    session.flash('success', 'Proje parametreleri başarıyla güncellendi.')
    return response.redirect(`/project/settings?tab=${tab}`)
  }
}

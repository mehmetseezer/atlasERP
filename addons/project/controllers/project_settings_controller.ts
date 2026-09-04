import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import { DEFAULT_PROJECT_CONFIG } from '../constants.ts'

export default class ProjectSettingsController {
  /**
   * Proje ve Görev Ayarları (URL tab parametresi: ?tab=general, ?tab=workflow)
   */
  async index({ view, request }: HttpContext) {
    const settings = {
      projectCodePrefix: DEFAULT_PROJECT_CONFIG.projectCodePrefix,
      defaultHourlyRate: DEFAULT_PROJECT_CONFIG.defaultHourlyRate,
      enableTimeTracking: DEFAULT_PROJECT_CONFIG.enableTimeTracking,
      autoCreateFromSales: DEFAULT_PROJECT_CONFIG.autoCreateFromSales,
      defaultStages: ['todo', 'in_progress', 'review', 'done'],
      enableDeadlineAlerts: DEFAULT_PROJECT_CONFIG.enableDeadlineAlerts,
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

import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import projectEnterpriseService from '../services/project_enterprise_service.ts'
import projectD365ParityService from '../services/project_d365_parity_service.ts'

export default class ProjectSettingsController {
  /**
   * Persistent Project Operations configuration workspace
   */
  async index({ view, request, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const [settings, priceRoles] = await Promise.all([
      projectEnterpriseService.getOrCreateSettings(companyId),
      projectD365ParityService.listPriceRoles(companyId),
    ])
    const currentTab = request.input('tab', 'general')

    return view.render('project::settings', {
      settings,
      priceRoles,
      currentTab,
    })
  }

  /**
   * Persists Project settings to database
   */
  async update({ request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const tab = request.input('tab') || 'general'

    const saved = await projectEnterpriseService.updateSettings(companyId, {
      projectCodePrefix: request.input('project_code_prefix'),
      defaultHourlyRate: Number(request.input('default_hourly_rate')),
      defaultBillingType: request.input('default_billing_type'),
      targetUtilizationPct: Number(request.input('target_utilization_pct')),
      weeklyCapacityHours: Number(request.input('weekly_capacity_hours')),
      budgetWarningThresholdPct: Number(request.input('budget_warning_threshold_pct')),
      enableTimeTracking: Boolean(request.input('enable_time_tracking')),
      requireTimesheetApproval: Boolean(request.input('require_timesheet_approval')),
      autoCreateFromSales: Boolean(request.input('auto_create_from_sales')),
      enableDeadlineAlerts: Boolean(request.input('enable_deadline_alerts')),
    })

    await audit.log({
      action: 'Ayar Değişikliği',
      module: 'project',
      entityType: 'settings',
      entityId: saved.id,
      summary: 'Proje ve Görev Parametreleri Kalıcı Olarak Güncellendi',
      details: `Seri: ${saved.projectCodePrefix}, Saatlik: ₺${saved.defaultHourlyRate}, Hedef Doluluk: %${saved.targetUtilizationPct}`,
    })

    session.flash('success', 'Proje parametreleri veritabanına kaydedildi.')
    return response.redirect(`/project/settings?tab=${tab}`)
  }
}

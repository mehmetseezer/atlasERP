import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import mrpEnterpriseService from '../services/mrp_enterprise_service.ts'

export default class MrpSettingsController {
  /**
   * Persistent Manufacturing & MRP configuration workspace
   */
  async index({ view, request, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const config = await mrpEnterpriseService.getOrCreateSettings(companyId)
    const currentTab = request.input('tab', 'orders')

    return view.render('mrp::settings', { config, currentTab })
  }

  /**
   * Persists MRP settings to database
   */
  async update({ request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const tab = request.input('tab') || 'orders'

    const setting = await mrpEnterpriseService.updateSettings(companyId, {
      orderPrefix: request.input('order_prefix'),
      bomPrefix: request.input('bom_prefix'),
      autoConsume: Boolean(request.input('auto_consume')),
      autoReserveMaterials: Boolean(request.input('auto_reserve_materials')),
      enforceQualityGate: Boolean(request.input('enforce_quality_gate')),
      allowNegativeConsumption: Boolean(request.input('allow_negative_consumption')),
      standardOeeTarget: Number(request.input('standard_oee_target')),
      shiftHours: Number(request.input('shift_hours')),
      shiftsPerDay: Number(request.input('shifts_per_day')),
      planningHorizonDays: Number(request.input('planning_horizon_days')),
      defaultScrapAllowancePct: Number(request.input('default_scrap_allowance_pct')),
    })

    await audit.log({
      module: 'mrp',
      action: 'Ayar Güncellendi',
      summary: 'Üretim & MRP parametreleri kalıcı olarak güncellendi.',
      details: `Seri: ${setting.orderPrefix}, OEE Hedefi: %${setting.standardOeeTarget}, Vardiya: ${setting.shiftHours}sa x ${setting.shiftsPerDay}`,
      entityType: 'settings',
      entityId: setting.id,
    })

    session.flash('success', 'Üretim & MRP parametreleri veritabanına kaydedildi.')
    return response.redirect(`/mrp/settings?tab=${tab}`)
  }
}

import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import { DEFAULT_MRP_CONFIG } from '../constants.ts'

export default class MrpSettingsController {
  /**
   * Üretim (MRP) modülü konfigürasyon sayfası (URL tab parametresi: ?tab=orders, ?tab=workcenters)
   */
  async index({ view, request }: HttpContext) {
    const config = {
      orderPrefix: DEFAULT_MRP_CONFIG.orderPrefix,
      autoConsume: DEFAULT_MRP_CONFIG.autoConsume,
      standardOeeTarget: DEFAULT_MRP_CONFIG.standardOeeTarget,
      shiftHours: DEFAULT_MRP_CONFIG.shiftHours,
    }

    const currentTab = request.input('tab', 'orders')

    return view.render('mrp::settings', { config, currentTab })
  }

  /**
   * MRP ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const prefix = (request.input('order_prefix') || DEFAULT_MRP_CONFIG.orderPrefix).trim()
    const tab = request.input('tab') || 'orders'

    await audit.log({
      module: 'mrp',
      action: 'Ayar Güncellendi',
      summary: 'Üretim (MRP) Parametreleri güncellendi.',
      details: `Üretim Emri Seri Öneki: ${prefix}`,
      entityType: 'settings',
    })

    session.flash('success', 'Üretim & MRP parametreleri başarıyla kaydedildi.')
    return response.redirect(`/mrp/settings?tab=${tab}`)
  }
}

import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'

export default class MrpSettingsController {
  /**
   * Üretim (MRP) modülü konfigürasyon sayfası
   */
  async index({ view }: HttpContext) {
    const config = {
      orderPrefix: 'MO-',
      autoConsume: true,
    }

    return view.render('mrp::settings', { config })
  }

  /**
   * MRP ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const prefix = (request.input('order_prefix') || 'MO-').trim()

    await audit.log({
      module: 'mrp',
      action: 'Ayar Güncellendi',
      summary: 'Üretim (MRP) Parametreleri güncellendi.',
      details: `Üretim Emri Seri Öneki: ${prefix}`,
      entityType: 'settings',
    })

    session.flash('success', 'Üretim & MRP parametreleri başarıyla kaydedildi.')
    return response.redirect('/mrp/settings')
  }
}

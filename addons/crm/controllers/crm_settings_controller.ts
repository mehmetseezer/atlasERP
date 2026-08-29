import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'

export default class CrmSettingsController {
  /**
   * CRM modülü konfigürasyon sayfası
   */
  async index({ view }: HttpContext) {
    const config = {
      defaultProbability: 10,
      autoCreateContact: true,
    }

    return view.render('crm::settings', { config })
  }

  /**
   * CRM ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const defaultProbability = Number(request.input('default_probability')) || 10

    await audit.log({
      module: 'crm',
      action: 'Ayar Güncellendi',
      summary: 'CRM & Müşteri İlişkileri Parametreleri güncellendi.',
      details: `Varsayılan Başarı Olasılığı: %${defaultProbability}`,
      entityType: 'settings',
    })

    session.flash('success', 'CRM & Satış Hunisi parametreleri başarıyla kaydedildi.')
    return response.redirect('/crm/settings')
  }
}

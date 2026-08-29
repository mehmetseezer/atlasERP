import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'

export default class ContactSettingsController {
  /**
   * Rehber modülü konfigürasyon sayfası
   */
  async index({ view }: HttpContext) {
    const config = {
      defaultType: 'company',
      availableTags: 'Müşteri, Tedarikçi, VIP, Bayi, Stratejik Ortak',
      requireTaxIdForCompany: true,
    }

    return view.render('contacts::settings', { config })
  }

  /**
   * Rehber ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    await audit.log({
      action: 'Ayar Değişikliği',
      module: 'contacts',
      entityType: 'settings',
      summary: 'Rehber ve Cari Parametreleri Güncellendi',
      details: JSON.stringify(request.all()),
    })

    session.flash('success', 'Rehber ve cari parametreleri başarıyla güncellendi.')
    return response.redirect('/contacts/settings')
  }
}

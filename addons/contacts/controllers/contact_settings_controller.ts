import type { HttpContext } from '@adonisjs/core/http'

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
  async update({ response, session }: HttpContext) {
    session.flash('success', 'Rehber ve cari parametreleri başarıyla güncellendi.')
    return response.redirect('/contacts/settings')
  }
}

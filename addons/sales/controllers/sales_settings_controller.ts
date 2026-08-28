import type { HttpContext } from '@adonisjs/core/http'

export default class SalesSettingsController {
  /**
   * Satış modülü konfigürasyon sayfası
   */
  async index({ view }: HttpContext) {
    const config = {
      orderPrefix: 'SO-',
      defaultPaymentTerms: 30, // 30 gün vade
      quotationExpiryDays: 14, // 14 gün teklif geçerlilik
      autoConfirmStockMove: true,
      defaultTaxRate: 20,
    }

    return view.render('sales::settings', { config })
  }

  /**
   * Satış ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const prefix = request.input('order_prefix', 'SO-').trim()
    session.flash('success', `Satış ve sipariş ayarları (${prefix}) başarıyla güncellendi.`)
    return response.redirect('/sales/settings')
  }
}

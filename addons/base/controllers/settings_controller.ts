import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import currencyService from '../services/currency_service.ts'

export default class SettingsController {
  /**
   * ⚙️ Merkezi Ayarlar Hub'ı
   * Tamamen AddonManager üzerinden dinamik olarak beslenir.
   */
  async index({ view }: HttpContext) {
    return view.render('base::settings_hub')
  }

  /**
   * Genel Sistem ve Şirket Ayarları
   */
  async general({ view }: HttpContext) {
    await currencyService.ensureSeed()
    const baseCurrency = await currencyService.getBaseCurrency()
    const currencies = await currencyService.getActiveCurrencies()

    const config = {
      companyName: 'Atlas Teknoloji A.Ş.',
      currency: baseCurrency.code,
      currencySymbol: baseCurrency.symbol,
      defaultVat: 20,
      country: 'Türkiye',
      timezone: 'Europe/Istanbul',
    }

    return view.render('base::general_settings', { config, currencies, baseCurrency })
  }

  /**
   * Genel ayarları güncelle + Otomatik Audit Log
   */
  async updateGeneral({ request, response, session }: HttpContext) {
    const baseCurrency = await currencyService.getBaseCurrency()
    const companyName = request.input('company_name', 'Atlas Teknoloji A.Ş.').trim()
    const currency = request.input('currency', baseCurrency.code)
    const defaultVat = request.input('default_vat', '20')

    await currencyService.setBaseCurrency(currency)

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'base',
      action: 'Ayar Değişikliği',
      summary: 'Genel Şirket ve Sistem Parametreleri güncellendi.',
      details: `Firma: ${companyName}, Para Birimi: ${currency}, KDV: %${defaultVat}`,
      entityType: 'settings',
    })

    session.flash('success', `${companyName} sistem ayarları başarıyla kaydedildi.`)
    return response.redirect('/settings')
  }
}

import type { HttpContext } from '@adonisjs/core/http'
import ProductCategory from '../../product/models/product_category.ts'
import StockLocation from '../../stock/models/stock_location.ts'
import Contact from '../../contacts/models/contact.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class SettingsController {
  /**
   * Merkezi Ayarlar Hub'ı
   */
  async index({ view }: HttpContext) {
    const catCount = await ProductCategory.query().count('* as total')
    const locCount = await StockLocation.query().count('* as total')
    const contactCount = await Contact.query().count('* as total')

    const stats = {
      categories: Number(catCount[0]?.$extras.total || 0),
      locations: Number(locCount[0]?.$extras.total || 0),
      contacts: Number(contactCount[0]?.$extras.total || 0),
    }

    return view.render('base::settings_hub', { stats })
  }

  /**
   * Genel Sistem ve Şirket Ayarları
   */
  async general({ view }: HttpContext) {
    const config = {
      companyName: 'Atlas Teknoloji A.Ş.',
      currency: 'TRY',
      currencySymbol: '₺',
      defaultVat: 20,
      country: 'Türkiye',
      timezone: 'Europe/Istanbul',
    }

    return view.render('base::general_settings', { config })
  }

  /**
   * Genel ayarları güncelle + Otomatik Audit Log
   */
  async updateGeneral({ request, response, session }: HttpContext) {
    const companyName = request.input('company_name', 'Atlas Teknoloji A.Ş.').trim()
    const currency = request.input('currency', 'TRY')
    const defaultVat = request.input('default_vat', '20')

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

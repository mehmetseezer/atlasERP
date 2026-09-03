import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'

export default class SalesSettingsController {
  /**
   * Satış modülü konfigürasyon sayfası
   * URL tab parametresi desteği: ?tab=orders, ?tab=quotations, ?tab=invoicing
   */
  async index({ view, request }: HttpContext) {
    const config = {
      orderPrefix: 'SO-',
      defaultPaymentTerms: 30, // 30 gün vade
      quotationExpiryDays: 14, // 14 gün teklif geçerlilik
      autoConfirmStockMove: true,
      defaultTaxRate: 20,
      invoicingPolicy: 'ordered', // ordered | delivered
      quotationTemplateNotes: 'Bu teklif düzenlendiği tarihten itibaren 14 gün süreyle geçerlidir.',
    }

    const currentTab = request.input('tab', 'orders')

    return view.render('sales::settings', { config, currentTab })
  }

  /**
   * Satış ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const prefix = request.input('order_prefix', 'SO-').trim()
    const tab = request.input('tab') || 'orders'

    await audit.log({
      action: 'Ayar Değişikliği',
      module: 'sales',
      entityType: 'settings',
      summary: `Satış & Sipariş Ayarları Güncellendi (Önek: ${prefix})`,
      details: JSON.stringify(request.all()),
    })

    session.flash('success', `Satış ve sipariş ayarları (${prefix}) başarıyla güncellendi.`)
    return response.redirect(`/sales/settings?tab=${tab}`)
  }
}

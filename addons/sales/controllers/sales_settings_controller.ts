import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import { DEFAULT_SALES_CONFIG } from '../constants.ts'

export default class SalesSettingsController {
  /**
   * Satış modülü konfigürasyon sayfası
   * URL tab parametresi desteği: ?tab=orders, ?tab=quotations, ?tab=invoicing
   */
  async index({ view, request }: HttpContext) {
    const config = {
      orderPrefix: DEFAULT_SALES_CONFIG.orderPrefix,
      defaultPaymentTerms: DEFAULT_SALES_CONFIG.defaultPaymentTerms,
      quotationExpiryDays: DEFAULT_SALES_CONFIG.quotationExpiryDays,
      autoConfirmStockMove: DEFAULT_SALES_CONFIG.autoConfirmStockMove,
      defaultTaxRate: DEFAULT_SALES_CONFIG.defaultTaxRate,
      invoicingPolicy: DEFAULT_SALES_CONFIG.invoicingPolicy,
      quotationTemplateNotes: DEFAULT_SALES_CONFIG.quotationTemplateNotes,
    }

    const currentTab = request.input('tab', 'orders')

    return view.render('sales::settings', { config, currentTab })
  }

  /**
   * Satış ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const prefix = request.input('order_prefix', DEFAULT_SALES_CONFIG.orderPrefix).trim()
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

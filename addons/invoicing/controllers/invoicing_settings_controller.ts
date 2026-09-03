import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import currencyService from '../../base/services/currency_service.ts'

export default class InvoicingSettingsController {
  /**
   * Faturalama & Muhasebe Ayarları (URL tab parametresi: ?tab=taxes, ?tab=terms, ?tab=fiscal)
   */
  async index({ view, request }: HttpContext) {
    const baseCurrency = await currencyService.getBaseCurrency()

    const settings = {
      defaultTaxRate: 20,
      currency: baseCurrency.code,
      currencySymbol: baseCurrency.symbol,
      paymentTermsDays: 14,
      autoPostInvoices: true,
      withholdingRate: 0,
      lockDate: '2025-12-31',
      fiscalYearStart: '01-01',
    }

    const currentTab = request.input('tab', 'taxes')

    return view.render('invoicing::settings', { settings, currentTab })
  }

  async update({ request, response, session }: HttpContext) {
    const taxRate = Number(request.input('default_tax_rate')) || 20
    const paymentTerms = Number(request.input('payment_terms_days')) || 14
    const tab = request.input('tab') || 'taxes'

    await audit.log({
      module: 'invoicing',
      action: 'Ayar Güncellendi',
      summary: 'Faturalama ve Finans Parametreleri güncellendi.',
      details: `Varsayılan KDV: %${taxRate}, Vade: ${paymentTerms} gün`,
      entityType: 'settings',
    })

    session.flash('success', 'Faturalama ayarları başarıyla kaydedildi.')
    return response.redirect(`/invoicing/settings?tab=${tab}`)
  }
}

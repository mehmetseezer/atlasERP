import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import currencyService from '../../base/services/currency_service.ts'
import { DEFAULT_INVOICING_CONFIG } from '../constants.ts'

export default class InvoicingSettingsController {
  /**
   * Faturalama & Muhasebe Ayarları (URL tab parametresi: ?tab=taxes, ?tab=terms, ?tab=fiscal)
   */
  async index({ view, request }: HttpContext) {
    const baseCurrency = await currencyService.getBaseCurrency()

    const settings = {
      ...DEFAULT_INVOICING_CONFIG,
      currency: baseCurrency.code,
      currencySymbol: baseCurrency.symbol,
    }

    const currentTab = request.input('tab', 'taxes')

    return view.render('invoicing::settings', { settings, currentTab })
  }

  async update({ request, response, session }: HttpContext) {
    const taxRate =
      Number(request.input('default_tax_rate')) || DEFAULT_INVOICING_CONFIG.defaultTaxRate
    const paymentTerms =
      Number(request.input('payment_terms_days')) || DEFAULT_INVOICING_CONFIG.paymentTermsDays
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

import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'

export default class InvoicingSettingsController {
  async index({ view }: HttpContext) {
    const settings = {
      defaultTaxRate: 20,
      currency: 'TRY',
      currencySymbol: '₺',
      paymentTermsDays: 14,
      autoPostInvoices: true,
    }

    return view.render('invoicing::settings', { settings })
  }

  async update({ request, response, session }: HttpContext) {
    const taxRate = Number(request.input('default_tax_rate')) || 20
    const paymentTerms = Number(request.input('payment_terms_days')) || 14

    await audit.log({
      module: 'invoicing',
      action: 'Ayar Güncellendi',
      summary: 'Faturalama ve Finans Parametreleri güncellendi.',
      details: `Varsayılan KDV: %${taxRate}, Vade: ${paymentTerms} gün`,
      entityType: 'settings',
    })

    session.flash('success', 'Faturalama ayarları başarıyla kaydedildi.')
    return response.redirect('/invoicing/settings')
  }
}

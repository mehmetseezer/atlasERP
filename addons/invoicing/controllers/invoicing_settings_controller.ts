import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import currencyService from '../../base/services/currency_service.ts'
import FinanceEnterpriseService from '../services/finance_enterprise_service.ts'

export default class InvoicingSettingsController {
  private service = new FinanceEnterpriseService()

  async index(ctx: HttpContext) {
    const { view, request } = ctx
    const companyId = Number((ctx as any).activeCompany?.id || 1)
    const [baseCurrency, settings] = await Promise.all([
      currencyService.getBaseCurrency(),
      this.service.getOrCreateSettings(companyId),
    ])

    const currentTab = String(request.input('tab') || 'taxes')

    return view.render('invoicing::settings', {
      settings,
      baseCurrency,
      currentTab,
    })
  }

  async update(ctx: HttpContext) {
    const { request, response, session } = ctx
    const companyId = Number((ctx as any).activeCompany?.id || 1)
    const tab = String(request.input('tab') || 'taxes')

    const updated = await this.service.updateSettings(companyId, {
      ...request.all(),
      tab,
    })

    await audit.log({
      module: 'invoicing',
      action: 'Ayar Güncellendi',
      summary: 'Faturalama ve Muhasebe parametreleri kalıcı olarak kaydedildi.',
      details: `Varsayılan KDV: %${updated.defaultTaxRate}, Vade: ${updated.paymentTermsDays} gün, Kilit Tarihi: ${updated.lockDate || 'Yok'}`,
      entityType: 'invoicing_settings',
      entityId: updated.id,
    })

    session.flash('success', 'Muhasebe ve faturalama ayarları veritabanına kaydedildi.')
    return response.redirect(`/invoicing/settings?tab=${tab}`)
  }
}

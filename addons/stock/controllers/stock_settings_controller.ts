import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import StockEnterpriseService from '../services/stock_enterprise_service.ts'
import { VALUATION_METHOD_LABELS } from '../domain/stock_valuation_engine.ts'

export default class StockSettingsController {
  private service = new StockEnterpriseService()

  async index(ctx: HttpContext) {
    const { view, request } = ctx
    const companyId = Number((ctx as any).activeCompany?.id || 1)
    const config = await this.service.getOrCreateSettings(companyId)
    const currentTab = String(request.input('tab') || 'operations')

    return view.render('stock::settings', {
      config,
      currentTab,
      methodLabels: VALUATION_METHOD_LABELS,
    })
  }

  async update(ctx: HttpContext) {
    const { request, response, session } = ctx
    const companyId = Number((ctx as any).activeCompany?.id || 1)
    const tab = String(request.input('tab') || 'operations')

    const updated = await this.service.updateSettings(companyId, {
      ...request.all(),
      tab,
    })

    await audit.log({
      module: 'stock',
      action: 'Ayar Güncellendi',
      summary: 'Stok ve Depo Yönetimi parametreleri kalıcı olarak kaydedildi.',
      details: `Değerleme: ${updated.valuationMethod.toUpperCase()}, Negatif Stok: ${updated.allowNegativeStock ? 'Açık' : 'Kapalı'}, Sayım Toleransı: %${updated.cycleCountTolerancePct}`,
      entityType: 'stock_settings',
      entityId: updated.id,
    })

    session.flash('success', 'Stok ve depo parametreleri veritabanına kaydedildi.')
    return response.redirect(`/stock/settings?tab=${tab}`)
  }
}

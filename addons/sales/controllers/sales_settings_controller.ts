import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import salesEnterpriseService from '../services/sales_enterprise_service.ts'

export default class SalesSettingsController {
  async index({ view, request }: HttpContext) {
    const config = await salesEnterpriseService.getSettings()
    const currentTab = request.input('tab', 'numbering')
    return view.render('sales::settings', { config, currentTab })
  }

  async update({ request, response, session }: HttpContext) {
    const tab = request.input('tab', 'numbering')
    const boolVal = (k: string) => request.input(k) === 'on' || request.input(k) === '1'

    if (tab === 'numbering') {
      await salesEnterpriseService.saveSettings({
        orderPrefix: String(request.input('order_prefix') || 'SO').toUpperCase(),
        quotationPrefix: String(request.input('quotation_prefix') || 'QT').toUpperCase(),
        subscriptionPrefix: String(request.input('subscription_prefix') || 'SUB').toUpperCase(),
        defaultValidityDays: Number(request.input('default_validity_days') || 15),
        defaultPaymentTerm: String(request.input('default_payment_term') || '30_days'),
      })
    } else if (tab === 'pricing') {
      await salesEnterpriseService.saveSettings({
        maxDiscountPercent: Number(request.input('max_discount_percent') || 20),
        enforceCreditLimit: boolVal('enforce_credit_limit'),
      })
    } else if (tab === 'automation') {
      await salesEnterpriseService.saveSettings({
        autoReserveStock: boolVal('auto_reserve_stock'),
        autoCreateDelivery: boolVal('auto_create_delivery'),
      })
    }

    await audit.log({
      module: 'sales',
      action: 'Ayar Değişikliği',
      entityType: 'settings',
      summary: `Satış parametreleri güncellendi (${tab}).`,
      details: JSON.stringify(request.all()),
    })

    session.flash('success', 'Satış modülü parametreleri kalıcı olarak kaydedildi.')
    return response.redirect(`/sales/settings?tab=${tab}`)
  }
}

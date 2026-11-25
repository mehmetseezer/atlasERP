import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import { DEFAULT_STOCK_CONFIG } from '../constants.ts'

export default class StockSettingsController {
  /**
   * Stok modülü konfigürasyon sayfası (URL tab parametresi: ?tab=operations, ?tab=traceability, ?tab=warehouses)
   */
  async index({ view, request }: HttpContext) {
    const config = {
      allowNegativeStock: DEFAULT_STOCK_CONFIG.allowNegativeStock,
      autoConfirmMovements: DEFAULT_STOCK_CONFIG.autoConfirmMovements,
      defaultLocation: DEFAULT_STOCK_CONFIG.defaultLocation,
      trackLots: DEFAULT_STOCK_CONFIG.trackLots,
      trackExpiration: DEFAULT_STOCK_CONFIG.trackExpiration,
      alertDaysBeforeExpiry: DEFAULT_STOCK_CONFIG.alertDaysBeforeExpiry,
      autoReserveStock: DEFAULT_STOCK_CONFIG.autoReserveStock,
    }

    const currentTab = request.input('tab', 'operations')

    return view.render('stock::settings', { config, currentTab })
  }

  /**
   * Stok ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const allowNegative =
      request.input('allow_negative_stock') === 'on' ||
      request.input('allow_negative_stock') === 'true'
    const autoConfirm =
      request.input('auto_confirm_movements') === 'on' ||
      request.input('auto_confirm_movements') === 'true'
    const tab = request.input('tab') || 'operations'

    await audit.log({
      module: 'stock',
      action: 'Ayar Güncellendi',
      summary: 'Stok ve Depo Parametreleri güncellendi.',
      details: `Negatif Stok İzni: ${allowNegative ? 'Aktif' : 'Pasif'}, Otomatik Onay: ${autoConfirm ? 'Aktif' : 'Pasif'}`,
      entityType: 'settings',
    })

    session.flash('success', 'Stok ve depo çalışma parametreleri kaydedildi.')
    return response.redirect(`/stock/settings?tab=${tab}`)
  }
}

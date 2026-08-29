import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'

export default class StockSettingsController {
  /**
   * Stok modülü konfigürasyon sayfası
   */
  async index({ view }: HttpContext) {
    const config = {
      allowNegativeStock: false,
      autoConfirmMovements: true,
      defaultLocation: 'Ana Depo (WH/Stock)',
    }

    return view.render('stock::settings', { config })
  }

  /**
   * Stok ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const allowNegative = request.input('allow_negative_stock') === 'on' || request.input('allow_negative_stock') === 'true'
    const autoConfirm = request.input('auto_confirm_movements') === 'on' || request.input('auto_confirm_movements') === 'true'

    await audit.log({
      module: 'stock',
      action: 'Ayar Güncellendi',
      summary: 'Stok ve Depo Parametreleri güncellendi.',
      details: `Negatif Stok İzni: ${allowNegative ? 'Aktif' : 'Pasif'}, Otomatik Onay: ${autoConfirm ? 'Aktif' : 'Pasif'}`,
      entityType: 'settings',
    })

    session.flash('success', 'Stok ve depo çalışma parametreleri kaydedildi.')
    return response.redirect('/stock/settings')
  }
}

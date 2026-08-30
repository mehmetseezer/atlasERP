import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import ProductCategory from '../models/product_category.ts'

export default class ProductSettingsController {
  /**
   * Ürün modülü konfigürasyon sayfası
   */
  async index({ view }: HttpContext) {
    const [categories] = await Promise.all([
      ProductCategory.query().withCount('products').orderBy('name', 'asc'),
    ])

    const config = {
      defaultUnitOfMeasure: 'Adet',
      autoGenerateBarcode: true,
      barcodePrefix: '290',
    }

    return view.render('product::settings', {
      config,
      categories,
    })
  }

  /**
   * Ürün ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const barcodePrefix = (request.input('barcode_prefix') || '290').trim()
    const autoBarcode = request.input('auto_generate_barcode') === 'on' || request.input('auto_generate_barcode') === 'true'

    await audit.log({
      module: 'product',
      action: 'Ayar Güncellendi',
      summary: 'Ürün ve Katalog Parametreleri güncellendi.',
      details: `Barkod Öneki: ${barcodePrefix}, Otomatik Barkod: ${autoBarcode ? 'Aktif' : 'Pasif'}`,
      entityType: 'settings',
    })

    session.flash('success', 'Ürün ve katalog parametreleri başarıyla kaydedildi.')
    return response.redirect('/product/settings')
  }
}

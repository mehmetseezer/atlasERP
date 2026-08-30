import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import ProductCategory from '../models/product_category.ts'
import ProductPricelist from '../models/product_pricelist.ts'
import PricelistItem from '../models/pricelist_item.ts'
import ProductTemplate from '../models/product_template.ts'

export default class ProductSettingsController {
  /**
   * Ürün modülü konfigürasyon sayfası (Kategoriler, Fiyat Listeleri, Barkod, UoM)
   */
  async index({ view }: HttpContext) {
    const [categories, pricelists, products] = await Promise.all([
      ProductCategory.query().withCount('products').orderBy('name', 'asc'),
      ProductPricelist.query().preload('items', (q) => q.preload('product')).orderBy('id', 'asc'),
      ProductTemplate.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    const config = {
      defaultUnitOfMeasure: 'Adet',
      autoGenerateBarcode: true,
      barcodePrefix: '290',
    }

    return view.render('product::settings', {
      config,
      categories,
      pricelists,
      products,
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

  /**
   * 🏷️ Yeni Fiyat Listesi Ekle
   */
  async storePricelist({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const code = (request.input('code') || '').trim() || null
    const currency = request.input('currency') || 'TRY'
    const discountPolicy = request.input('discount_policy') || 'with_discount'
    const notes = request.input('notes')

    if (!name) {
      session.flash('error', 'Fiyat listesi adı zorunludur.')
      return response.redirect('/product/settings')
    }

    const pricelist = await ProductPricelist.create({
      name,
      code,
      currency,
      discountPolicy,
      isActive: true,
      notes,
    })

    await audit.log({
      module: 'product',
      action: 'Fiyat Listesi Eklendi',
      summary: `"${pricelist.name}" fiyat listesi tanımlandı.`,
      entityType: 'pricelist',
      entityId: pricelist.id,
    })

    session.flash('success', `"${pricelist.name}" fiyat listesi başarıyla oluşturuldu.`)
    return response.redirect('/product/settings')
  }

  /**
   * ➕ Fiyat Listesine Kural / Kademeli İskonto Ekle
   */
  async storePricelistItem({ request, response, session }: HttpContext) {
    const pricelistId = Number(request.input('pricelist_id'))
    const productId = request.input('product_id') ? Number(request.input('product_id')) : null
    const minQuantity = Number(request.input('min_quantity')) || 1
    const computePrice = request.input('compute_price') || 'percentage'
    const percentDiscount = Number(request.input('percent_discount')) || 0
    const fixedPrice = Number(request.input('fixed_price')) || 0

    if (!pricelistId) {
      session.flash('error', 'Fiyat listesi seçilmelidir.')
      return response.redirect('/product/settings')
    }

    await PricelistItem.create({
      pricelistId,
      productId,
      minQuantity,
      computePrice,
      percentDiscount,
      fixedPrice,
    })

    session.flash('success', 'Fiyat listesi iskonto kuralı başarıyla eklendi.')
    return response.redirect('/product/settings')
  }

  /**
   * 🗑️ Fiyat Listesini Sil
   */
  async deletePricelist({ params, response, session }: HttpContext) {
    const pricelist = await ProductPricelist.find(params.id)
    if (pricelist) {
      const name = pricelist.name
      await pricelist.delete()
      await audit.log({
        module: 'product',
        action: 'Fiyat Listesi Silindi',
        summary: `"${name}" fiyat listesi silindi.`,
        entityType: 'pricelist',
        entityId: Number(params.id),
      })
      session.flash('success', `"${name}" fiyat listesi silindi.`)
    }
    return response.redirect('/product/settings')
  }
}

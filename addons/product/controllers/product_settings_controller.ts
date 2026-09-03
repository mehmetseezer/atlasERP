import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import ProductCategory from '../models/product_category.ts'
import ProductPricelist from '../models/product_pricelist.ts'
import PricelistItem from '../models/pricelist_item.ts'
import ProductTemplate from '../models/product_template.ts'
import ProductAttribute from '../models/product_attribute.ts'
import ProductAttributeValue from '../models/product_attribute_value.ts'

export default class ProductSettingsController {
  /**
   * Ürün modülü konfigürasyon sayfası (Kategoriler, Nitelikler, Fiyat Listeleri, Barkod, UoM)
   */
  async index({ view, request }: HttpContext) {
    const [categories, pricelists, attributes, products] = await Promise.all([
      ProductCategory.query().withCount('products').orderBy('name', 'asc'),
      ProductPricelist.query().preload('items', (q) => q.preload('product')).orderBy('id', 'asc'),
      ProductAttribute.query().preload('values', (vq) => vq.orderBy('sequence', 'asc')).orderBy('sequence', 'asc'),
      ProductTemplate.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    const config = {
      defaultUnitOfMeasure: 'Adet',
      autoGenerateBarcode: true,
      barcodePrefix: '290',
    }

    const currentTab = request.input('tab', 'categories')

    return view.render('product::settings', {
      config,
      categories,
      pricelists,
      attributes,
      products,
      currentTab,
    })
  }

  /**
   * 🏷️ Fiyat Listeleri Sekmesi / Sayfası (Odoo Menü Uyumu)
   */
  async pricelists(ctx: HttpContext) {
    const [categories, pricelists, attributes, products] = await Promise.all([
      ProductCategory.query().withCount('products').orderBy('name', 'asc'),
      ProductPricelist.query().preload('items', (q) => q.preload('product')).orderBy('id', 'asc'),
      ProductAttribute.query().preload('values', (vq) => vq.orderBy('sequence', 'asc')).orderBy('sequence', 'asc'),
      ProductTemplate.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    const config = {
      defaultUnitOfMeasure: 'Adet',
      autoGenerateBarcode: true,
      barcodePrefix: '290',
    }

    return ctx.view.render('product::settings', {
      config,
      categories,
      pricelists,
      attributes,
      products,
      currentTab: 'pricelists',
    })
  }

  /**
   * 🎨 Nitelikler & Özellikler Sekmesi / Sayfası (Odoo Menü Uyumu)
   */
  async attributes(ctx: HttpContext) {
    const [categories, pricelists, attributes, products] = await Promise.all([
      ProductCategory.query().withCount('products').orderBy('name', 'asc'),
      ProductPricelist.query().preload('items', (q) => q.preload('product')).orderBy('id', 'asc'),
      ProductAttribute.query().preload('values', (vq) => vq.orderBy('sequence', 'asc')).orderBy('sequence', 'asc'),
      ProductTemplate.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    const config = {
      defaultUnitOfMeasure: 'Adet',
      autoGenerateBarcode: true,
      barcodePrefix: '290',
    }

    return ctx.view.render('product::settings', {
      config,
      categories,
      pricelists,
      attributes,
      products,
      currentTab: 'attributes',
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
    return response.redirect('/product/pricelists')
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
      return response.redirect('/product/pricelists')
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
    return response.redirect('/product/pricelists')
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
    return response.redirect('/product/pricelists')
  }

  /**
   * 🎨 Yeni Ürün Niteliği Ekle (Renk, Beden, Voltaj vb.)
   */
  async storeAttribute({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const sequence = Number(request.input('sequence')) || 10

    if (!name) {
      session.flash('error', 'Nitelik adı zorunludur.')
      return response.redirect('/product/attributes')
    }

    const attr = await ProductAttribute.create({ name, sequence })
    session.flash('success', `"${attr.name}" niteliği eklendi.`)
    return response.redirect('/product/attributes')
  }

  /**
   * ➕ Niteliğe Değer Ekle (Örn: Siyah, Mavi / S, M, L)
   */
  async storeAttributeValue({ request, response, session }: HttpContext) {
    const attributeId = Number(request.input('attribute_id'))
    const name = (request.input('name') || '').trim()
    const colorCode = (request.input('color_code') || '').trim() || null

    if (!attributeId || !name) {
      session.flash('error', 'Nitelik ve değer adı zorunludur.')
      return response.redirect('/product/attributes')
    }

    await ProductAttributeValue.create({
      attributeId,
      name,
      colorCode,
      sequence: 10,
    })

    session.flash('success', `"${name}" seçeneği eklendi.`)
    return response.redirect('/product/attributes')
  }

  /**
   * 🗑️ Nitelik Sil
   */
  async deleteAttribute({ params, response, session }: HttpContext) {
    const attr = await ProductAttribute.find(params.id)
    if (attr) {
      const name = attr.name
      await attr.delete()
      session.flash('success', `"${name}" niteliği silindi.`)
    }
    return response.redirect('/product/attributes')
  }
}

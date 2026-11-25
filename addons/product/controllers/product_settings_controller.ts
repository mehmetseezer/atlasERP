import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import ProductPricelist from '../models/product_pricelist.ts'
import PricelistItem from '../models/pricelist_item.ts'
import ProductTemplate from '../models/product_template.ts'
import ProductAttribute from '../models/product_attribute.ts'
import ProductAttributeValue from '../models/product_attribute_value.ts'
import currencyService from '../../base/services/currency_service.ts'
import {
  DEFAULT_PRODUCT_CONFIG,
  isPricelistDiscountPolicy,
  isPricelistComputePrice,
} from '../constants.ts'

export default class ProductSettingsController {
  /**
   * Ürün modülü konfigürasyon sayfası (Barkod, UoM, Genel Parametreler)
   * Standart tab parametresi ile çalışır: ?tab=barcode, ?tab=uom, ?tab=general
   */
  async index({ view, request }: HttpContext) {
    const config = {
      defaultUnitOfMeasure: DEFAULT_PRODUCT_CONFIG.defaultUnitOfMeasure,
      autoGenerateBarcode: DEFAULT_PRODUCT_CONFIG.autoGenerateBarcode,
      barcodePrefix: DEFAULT_PRODUCT_CONFIG.barcodePrefix,
    }

    const currentTab = request.input('tab', 'barcode')

    return view.render('product::settings', {
      config,
      currentTab,
    })
  }

  /**
   * 🏷️ Fiyat Listeleri Müstakil Sayfası (/product/pricelists)
   */
  async pricelists(ctx: HttpContext) {
    const [pricelists, products] = await Promise.all([
      ProductPricelist.query()
        .preload('items', (q) => q.preload('product'))
        .orderBy('id', 'asc'),
      ProductTemplate.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    return ctx.view.render('product::pricelists', {
      pricelists,
      products,
    })
  }

  /**
   * 🎨 Nitelikler & Değerler Müstakil Sayfası (/product/attributes)
   */
  async attributes(ctx: HttpContext) {
    const attributes = await ProductAttribute.query()
      .preload('values', (vq) => vq.orderBy('sequence', 'asc'))
      .orderBy('sequence', 'asc')

    return ctx.view.render('product::attributes', {
      attributes,
    })
  }

  /**
   * Ürün ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const barcodePrefix = (
      request.input('barcode_prefix') || DEFAULT_PRODUCT_CONFIG.barcodePrefix
    ).trim()
    const autoBarcode =
      request.input('auto_generate_barcode') === 'on' ||
      request.input('auto_generate_barcode') === 'true'
    const tab = request.input('tab') || 'barcode'

    await audit.log({
      module: 'product',
      action: 'Ayar Güncellendi',
      summary: 'Ürün ve Katalog Parametreleri güncellendi.',
      details: `Barkod Öneki: ${barcodePrefix}, Otomatik Barkod: ${autoBarcode ? 'Aktif' : 'Pasif'}`,
      entityType: 'settings',
    })

    session.flash('success', 'Ürün ve katalog parametreleri başarıyla kaydedildi.')
    return response.redirect(`/product/settings?tab=${tab}`)
  }

  /**
   * 🏷️ Yeni Fiyat Listesi Ekle
   */
  async storePricelist({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const code = (request.input('code') || '').trim() || null
    const baseCurrency = await currencyService.getBaseCurrency()
    const currency = (request.input('currency') || baseCurrency.code).trim().toUpperCase()
    const rawDiscountPolicy = request.input('discount_policy')
    const discountPolicy = isPricelistDiscountPolicy(rawDiscountPolicy)
      ? rawDiscountPolicy
      : 'with_discount'
    const notes = (request.input('notes') || '').trim() || null

    if (!name) {
      session.flash('error', 'Fiyat listesi adı zorunludur.')
      return response.redirect('/product/pricelists')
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
    const minQuantity = Math.max(1, Number(request.input('min_quantity')) || 1)
    const rawComputePrice = request.input('compute_price')
    const computePrice = isPricelistComputePrice(rawComputePrice) ? rawComputePrice : 'percentage'
    const percentDiscount = Math.max(0, Number(request.input('percent_discount')) || 0)
    const fixedPrice = Math.max(0, Number(request.input('fixed_price')) || 0)

    if (!pricelistId || Number.isNaN(pricelistId) || pricelistId <= 0) {
      session.flash('error', 'Geçerli bir fiyat listesi seçilmelidir.')
      return response.redirect('/product/pricelists')
    }

    await PricelistItem.create({
      pricelistId,
      productId: productId && !Number.isNaN(productId) && productId > 0 ? productId : null,
      categoryId: null,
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
    const pricelistId = Number(params.id)
    if (pricelistId && !Number.isNaN(pricelistId) && pricelistId > 0) {
      const pricelist = await ProductPricelist.find(pricelistId)
      if (pricelist) {
        const name = pricelist.name
        await pricelist.delete()
        await audit.log({
          module: 'product',
          action: 'Fiyat Listesi Silindi',
          summary: `"${name}" fiyat listesi silindi.`,
          entityType: 'pricelist',
          entityId: pricelistId,
        })
        session.flash('success', `"${name}" fiyat listesi silindi.`)
      }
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

    if (!attributeId || Number.isNaN(attributeId) || attributeId <= 0 || !name) {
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
   * 🗑️ Nitelik Sil (İlişkisel Bütünlük Kalkanı)
   */
  async deleteAttribute({ params, response, session }: HttpContext) {
    const attrId = Number(params.id)
    if (attrId && !Number.isNaN(attrId) && attrId > 0) {
      const attr = await ProductAttribute.query().where('id', attrId).preload('values').first()
      if (attr) {
        if (attr.values && attr.values.length > 0) {
          session.flash(
            'error',
            `Bu niteliğe bağlı ${attr.values.length} adet seçenek/değer bulunmaktadır. Önce seçenekleri siliniz.`
          )
          return response.redirect('/product/attributes')
        }

        const name = attr.name
        await attr.delete()
        session.flash('success', `"${name}" niteliği silindi.`)
      }
    }
    return response.redirect('/product/attributes')
  }
}

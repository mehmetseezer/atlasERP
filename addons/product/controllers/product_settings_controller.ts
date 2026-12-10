import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import ProductPricelist from '../models/product_pricelist.ts'
import PricelistItem from '../models/pricelist_item.ts'
import ProductTemplate from '../models/product_template.ts'
import ProductAttribute from '../models/product_attribute.ts'
import ProductAttributeValue from '../models/product_attribute_value.ts'
import ProductSetting from '../models/product_setting.ts'
import Uom from '../models/uom.ts'
import currencyService from '../../base/services/currency_service.ts'
import {
  DEFAULT_PRODUCT_CONFIG,
  isPricelistDiscountPolicy,
  isPricelistComputePrice,
} from '../constants.ts'

export default class ProductSettingsController {
  /**
   * Ürün modülü konfigürasyon sayfası (Gerçek DB persistanslı ayarlar)
   */
  async index({ view, request }: HttpContext) {
    const [stored, uoms] = await Promise.all([
      ProductSetting.getMap({
        default_uom: DEFAULT_PRODUCT_CONFIG.defaultUnitOfMeasure,
        auto_generate_barcode: DEFAULT_PRODUCT_CONFIG.autoGenerateBarcode ? '1' : '0',
        barcode_prefix: DEFAULT_PRODUCT_CONFIG.barcodePrefix,
        sku_prefix: 'PRD',
        default_tax_rate: '20',
        default_costing_method: 'avco',
        enforce_unique_barcode: '1',
        require_approval_for_active: '0',
      }),
      Uom.query().orderBy('id', 'asc'),
    ])

    const config = {
      defaultUnitOfMeasure: stored.default_uom,
      autoGenerateBarcode: stored.auto_generate_barcode === '1',
      barcodePrefix: stored.barcode_prefix,
      skuPrefix: stored.sku_prefix,
      defaultTaxRate: Number(stored.default_tax_rate || 20),
      defaultCostingMethod: stored.default_costing_method || 'avco',
      enforceUniqueBarcode: stored.enforce_unique_barcode === '1',
      requireApprovalForActive: stored.require_approval_for_active === '1',
    }

    const currentTab = request.input('tab', 'barcode')

    return view.render('product::settings', {
      config,
      uoms,
      currentTab,
    })
  }

  /**
   * Ürün ayarlarını DB'ye kalıcı olarak kaydet
   */
  async update({ request, response, session, auth }: HttpContext) {
    const barcodePrefix = (
      request.input('barcode_prefix') || DEFAULT_PRODUCT_CONFIG.barcodePrefix
    ).trim()
    const autoBarcode =
      request.input('auto_generate_barcode') === 'on' ||
      request.input('auto_generate_barcode') === '1' ||
      request.input('auto_generate_barcode') === 'true'
    const defaultUom = (
      request.input('default_uom') || DEFAULT_PRODUCT_CONFIG.defaultUnitOfMeasure
    ).trim()
    const skuPrefix = (request.input('sku_prefix') || 'PRD').trim().toUpperCase()
    const defaultTaxRate = String(
      Math.min(100, Math.max(0, Number(request.input('default_tax_rate', 20)) || 0))
    )
    const defaultCostingMethod = String(request.input('default_costing_method', 'avco')).trim()
    const enforceUniqueBarcode =
      request.input('enforce_unique_barcode') === 'on' ||
      request.input('enforce_unique_barcode') === '1'
    const requireApproval =
      request.input('require_approval_for_active') === 'on' ||
      request.input('require_approval_for_active') === '1'
    const tab = request.input('tab') || 'barcode'

    const actor = auth.user?.fullName || auth.user?.email || 'Sistem'

    await ProductSetting.setMany(
      {
        barcode_prefix: barcodePrefix,
        auto_generate_barcode: autoBarcode ? '1' : '0',
        default_uom: defaultUom,
        sku_prefix: skuPrefix,
        default_tax_rate: defaultTaxRate,
        default_costing_method: defaultCostingMethod,
        enforce_unique_barcode: enforceUniqueBarcode ? '1' : '0',
        require_approval_for_active: requireApproval ? '1' : '0',
      },
      actor
    )

    await audit.log({
      module: 'product',
      action: 'Ayar Güncellendi',
      summary: 'Ürün ve Katalog Parametreleri veritabanına kaydedildi.',
      details: `SKU Öneki: ${skuPrefix}, Barkod Öneki: ${barcodePrefix}, Otomatik Barkod: ${autoBarcode ? 'Aktif' : 'Pasif'}, Varsayılan KDV: %${defaultTaxRate}`,
      entityType: 'settings',
    })

    session.flash('success', 'Ürün ve katalog parametreleri veritabanına kalıcı olarak kaydedildi.')
    return response.redirect(`/product/settings?tab=${tab}`)
  }

  /**
   * 🏷️ Fiyat Listeleri Sayfası (/product/pricelists)
   */
  async pricelists(ctx: HttpContext) {
    const [pricelists, products] = await Promise.all([
      ProductPricelist.query()
        .preload('items', (q) => q.preload('product').orderBy('id', 'desc'))
        .orderBy('id', 'asc'),
      ProductTemplate.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    const stats = {
      total: pricelists.length,
      active: pricelists.filter((p) => p.isActive).length,
      totalRules: pricelists.reduce((sum, p) => sum + (p.items ? p.items.length : 0), 0),
    }

    return ctx.view.render('product::pricelists', {
      pricelists,
      products,
      stats,
    })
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

    session.flash('success', `"${pricelist.name}" fiyat listesi oluşturuldu.`)
    return response.redirect('/product/pricelists')
  }

  /**
   * ✏️ Fiyat Listesi Güncelle / Aktif-Pasif Değiştir
   */
  async updatePricelist({ params, request, response, session }: HttpContext) {
    const pricelist = await ProductPricelist.find(Number(params.id))
    if (!pricelist) {
      session.flash('error', 'Fiyat listesi bulunamadı.')
      return response.redirect('/product/pricelists')
    }

    if (request.input('toggle_active') === '1') {
      pricelist.isActive = !pricelist.isActive
      await pricelist.save()
      session.flash(
        'success',
        `"${pricelist.name}" ${pricelist.isActive ? 'aktif' : 'pasif'} duruma alındı.`
      )
      return response.redirect('/product/pricelists')
    }

    const name = String(request.input('name', '')).trim()
    if (name) pricelist.name = name
    if (request.input('code') !== undefined) {
      pricelist.code = String(request.input('code', '')).trim() || null
    }
    if (request.input('currency')) {
      pricelist.currency = String(request.input('currency')).trim().toUpperCase()
    }
    if (request.input('notes') !== undefined) {
      pricelist.notes = String(request.input('notes', '')).trim() || null
    }
    await pricelist.save()

    session.flash('success', `"${pricelist.name}" güncellendi.`)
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
    const percentDiscount = Math.max(
      0,
      Math.min(100, Number(request.input('percent_discount')) || 0)
    )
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

    session.flash('success', 'Fiyat listesi iskonto kuralı eklendi.')
    return response.redirect('/product/pricelists')
  }

  /**
   * 🗑️ Fiyat Listesi Kuralını Sil
   */
  async deletePricelistItem({ params, response, session }: HttpContext) {
    const item = await PricelistItem.find(Number(params.itemId))
    if (item) {
      await item.delete()
      session.flash('info', 'Fiyat listesi kuralı silindi.')
    }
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
        await PricelistItem.query().where('pricelist_id', pricelist.id).delete()
        await pricelist.delete()
        await audit.log({
          module: 'product',
          action: 'Fiyat Listesi Silindi',
          summary: `"${name}" fiyat listesi ve kuralları silindi.`,
          entityType: 'pricelist',
          entityId: pricelistId,
        })
        session.flash('success', `"${name}" fiyat listesi silindi.`)
      }
    }
    return response.redirect('/product/pricelists')
  }

  /**
   * 🎨 Nitelikler & Değerler Sayfası (/product/attributes)
   */
  async attributes(ctx: HttpContext) {
    const attributes = await ProductAttribute.query()
      .preload('values', (vq) => vq.orderBy('sequence', 'asc').orderBy('id', 'asc'))
      .orderBy('sequence', 'asc')
      .orderBy('id', 'asc')

    const totalValues = attributes.reduce((sum, a) => sum + (a.values ? a.values.length : 0), 0)

    return ctx.view.render('product::attributes', {
      attributes,
      stats: {
        totalAttributes: attributes.length,
        totalValues,
      },
    })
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
   * ✏️ Ürün Niteliğini Güncelle
   */
  async updateAttribute({ params, request, response, session }: HttpContext) {
    const attr = await ProductAttribute.find(Number(params.id))
    if (!attr) {
      session.flash('error', 'Nitelik bulunamadı.')
      return response.redirect('/product/attributes')
    }

    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Nitelik adı boş olamaz.')
      return response.redirect('/product/attributes')
    }

    attr.name = name
    attr.sequence = Number(request.input('sequence')) || attr.sequence
    await attr.save()

    session.flash('success', `"${attr.name}" niteliği güncellendi.`)
    return response.redirect('/product/attributes')
  }

  /**
   * ➕ Niteliğe Değer Ekle (Örn: Siyah, Mavi / S, M, L)
   */
  async storeAttributeValue({ request, response, session }: HttpContext) {
    const attributeId = Number(request.input('attribute_id'))
    const name = (request.input('name') || '').trim()
    const colorCode = (request.input('color_code') || '').trim() || null
    const sequence = Number(request.input('sequence')) || 10

    if (!attributeId || Number.isNaN(attributeId) || attributeId <= 0 || !name) {
      session.flash('error', 'Nitelik ve değer adı zorunludur.')
      return response.redirect('/product/attributes')
    }

    await ProductAttributeValue.create({
      attributeId,
      name,
      colorCode,
      sequence,
    })

    session.flash('success', `"${name}" seçeneği eklendi.`)
    return response.redirect('/product/attributes')
  }

  /**
   * ✏️ Nitelik Değerini Güncelle
   */
  async updateAttributeValue({ params, request, response, session }: HttpContext) {
    const val = await ProductAttributeValue.find(Number(params.valId))
    if (!val) {
      session.flash('error', 'Nitelik değeri bulunamadı.')
      return response.redirect('/product/attributes')
    }

    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Değer adı boş olamaz.')
      return response.redirect('/product/attributes')
    }

    val.name = name
    val.colorCode = String(request.input('color_code', '')).trim() || null
    val.sequence = Number(request.input('sequence')) || val.sequence
    await val.save()

    session.flash('success', `"${val.name}" seçeneği güncellendi.`)
    return response.redirect('/product/attributes')
  }

  /**
   * 🗑️ Nitelik Değerini Sil
   */
  async deleteAttributeValue({ params, response, session }: HttpContext) {
    const val = await ProductAttributeValue.find(Number(params.valId))
    if (val) {
      const name = val.name
      await val.delete()
      session.flash('info', `"${name}" seçeneği silindi.`)
    }
    return response.redirect('/product/attributes')
  }

  /**
   * 🗑️ Nitelik Sil (Bağlı değerleri de temizleyerek veya güvenli kontrolle)
   */
  async deleteAttribute({ params, request, response, session }: HttpContext) {
    const attrId = Number(params.id)
    if (attrId && !Number.isNaN(attrId) && attrId > 0) {
      const attr = await ProductAttribute.query().where('id', attrId).preload('values').first()
      if (attr) {
        const forceCascade = request.input('cascade') === '1'
        if (attr.values && attr.values.length > 0 && !forceCascade) {
          session.flash(
            'error',
            `Bu niteliğe bağlı ${attr.values.length} adet seçenek bulunmaktadır. Önce seçeneklerin yanındaki sil butonunu kullanın veya tümünü silmeyi onaylayın.`
          )
          return response.redirect('/product/attributes')
        }

        const name = attr.name
        await ProductAttributeValue.query().where('attribute_id', attr.id).delete()
        await attr.delete()
        session.flash('success', `"${name}" niteliği silindi.`)
      }
    }
    return response.redirect('/product/attributes')
  }
}

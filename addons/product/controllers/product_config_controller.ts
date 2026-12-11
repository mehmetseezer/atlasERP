import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import ProductPricelist from '../models/product_pricelist.ts'
import PricelistItem from '../models/pricelist_item.ts'
import ProductTemplate from '../models/product_template.ts'
import ProductItemTemplate from '../models/product_item_template.ts'
import ProductCategory from '../models/product_category.ts'
import ProductAttribute from '../models/product_attribute.ts'
import ProductAttributeValue from '../models/product_attribute_value.ts'
import ProductSetting from '../models/product_setting.ts'
import UomCategory from '../models/uom_category.ts'
import Uom from '../models/uom.ts'
import currencyService from '../../base/services/currency_service.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'
import {
  DEFAULT_PRODUCT_PARAMETERS,
  PRODUCT_TYPE_DEFINITIONS,
  PRODUCT_LIFECYCLE_DEFINITIONS,
  ATTRIBUTE_DATA_TYPES,
  ATTRIBUTE_GROUPS,
  isPricelistDiscountPolicy,
  isPricelistComputePrice,
  isProductType,
} from '../domain/constants.ts'

export default class ProductConfigController {
  // ── 1. ENTERPRISE PARAMETERS (/product/settings) — Dynamics 365 SCM Style ──
  async settings({ view, request }: HttpContext) {
    const [params, uoms] = await Promise.all([
      ProductSetting.getAllParameters(),
      Uom.query().where('active', true).orderBy('id', 'asc'),
    ])

    return view.render('product::settings', {
      params,
      uoms,
      productTypes: Object.values(PRODUCT_TYPE_DEFINITIONS),
      lifecycleDefinitions: Object.values(PRODUCT_LIFECYCLE_DEFINITIONS),
      currentTab: String(request.input('tab', 'coding') || 'coding'),
    })
  }

  async updateSettings({ request, response, session, auth }: HttpContext) {
    const tab = String(request.input('tab', 'coding') || 'coding')
    const boolKeys = new Set([
      'sku_auto_generate',
      'auto_generate_barcode',
      'enforce_unique_barcode',
      'enforce_gs1_checkdigit',
      'allow_variant_price_override',
      'require_approval_for_active',
      'require_category',
      'require_brand',
    ])

    const updates: Record<string, string> = {}
    for (const key of Object.keys(DEFAULT_PRODUCT_PARAMETERS)) {
      if (boolKeys.has(key)) {
        const val = request.input(key)
        updates[key] = val === '1' || val === 'on' || val === 'true' ? '1' : '0'
      } else if (request.input(key) !== undefined) {
        updates[key] = String(request.input(key)).trim()
      }
    }

    const actor = auth.user?.fullName || auth.user?.email || 'Sistem'
    await ProductSetting.setMany(updates, actor)

    await audit.log({
      module: 'product',
      action: 'Ürün Parametreleri Güncellendi',
      summary: 'Kurumsal ürün yönetimi parametreleri veritabanına kaydedildi.',
      entityType: 'settings',
    })

    session.flash('success', 'Ürün yönetimi parametreleri veritabanına kalıcı olarak kaydedildi.')
    return response.redirect(`/product/settings?tab=${tab}`)
  }

  // ── 2. PRODUCT ITEM TEMPLATES (/product/templates) — Dynamics 365 / SAP ───
  async templates({ view }: HttpContext) {
    const [templates, categories, uoms] = await Promise.all([
      ProductItemTemplate.query()
        .preload('defaultCategory')
        .preload('defaultUom')
        .orderBy('id', 'asc'),
      ProductCategory.query().orderBy('name', 'asc'),
      Uom.query().where('active', true).orderBy('id', 'asc'),
    ])

    return view.render('product::templates', {
      templates,
      categories,
      uoms,
      productTypes: Object.values(PRODUCT_TYPE_DEFINITIONS),
      lifecycleDefinitions: Object.values(PRODUCT_LIFECYCLE_DEFINITIONS),
      stats: {
        total: templates.length,
        active: templates.filter((t) => t.isActive).length,
      },
    })
  }

  async storeTemplate({ request, response, session }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Şablon adı zorunludur.')
      return response.redirect('/product/templates')
    }

    const defaultType = isProductType(request.input('default_type'))
      ? request.input('default_type')
      : 'storable'

    await ProductItemTemplate.create({
      name,
      code: String(request.input('code', '')).trim().toUpperCase() || null,
      description: String(request.input('description', '')).trim() || null,
      defaultType,
      defaultCategoryId: Number(request.input('default_category_id')) || null,
      defaultUomId: Number(request.input('default_uom_id')) || null,
      defaultTaxRate: Math.min(
        100,
        Math.max(0, Number(request.input('default_tax_rate', 20)) || 0)
      ),
      defaultCostingMethod: String(request.input('default_costing_method', 'avco')).trim(),
      defaultTrackingType: String(request.input('default_tracking_type', 'none')).trim(),
      defaultLifecycleStage: String(request.input('default_lifecycle_stage', 'active')).trim(),
      defaultWarrantyMonths: Math.max(0, Number(request.input('default_warranty_months', 24)) || 0),
      defaultCanBeSold:
        request.input('default_can_be_sold') === '1' ||
        request.input('default_can_be_sold') === 'on',
      defaultCanBePurchased:
        request.input('default_can_be_purchased') === '1' ||
        request.input('default_can_be_purchased') === 'on',
      isActive: true,
    })

    session.flash('success', `"${name}" ürün şablonu oluşturuldu.`)
    return response.redirect('/product/templates')
  }

  async updateTemplate({ params, request, response, session }: HttpContext) {
    const tpl = await ProductItemTemplate.find(Number(params.id))
    if (!tpl) {
      session.flash('error', 'Şablon bulunamadı.')
      return response.redirect('/product/templates')
    }

    if (request.input('toggle_active') === '1') {
      tpl.isActive = !tpl.isActive
      await tpl.save()
      session.flash('success', `"${tpl.name}" ${tpl.isActive ? 'aktif' : 'pasif'} yapıldı.`)
      return response.redirect('/product/templates')
    }

    const name = String(request.input('name', '')).trim()
    if (name) tpl.name = name
    tpl.code = String(request.input('code', '')).trim().toUpperCase() || null
    tpl.description = String(request.input('description', '')).trim() || null
    if (isProductType(request.input('default_type')))
      tpl.defaultType = request.input('default_type')
    tpl.defaultTaxRate = Math.min(
      100,
      Math.max(0, Number(request.input('default_tax_rate', tpl.defaultTaxRate)) || 0)
    )
    tpl.defaultCostingMethod = String(
      request.input('default_costing_method', tpl.defaultCostingMethod)
    ).trim()
    await tpl.save()

    session.flash('success', `"${tpl.name}" şablonu güncellendi.`)
    return response.redirect('/product/templates')
  }

  async destroyTemplate({ params, response, session }: HttpContext) {
    const tpl = await ProductItemTemplate.find(Number(params.id))
    if (tpl) {
      const name = tpl.name
      await tpl.delete()
      session.flash('info', `"${name}" şablonu silindi.`)
    }
    return response.redirect('/product/templates')
  }

  // ── 3. CATEGORIES & TAXONOMY (/product/categories) ────────────────────────
  async categories({ view, request, response }: HttpContext) {
    const q = String(request.input('q', '') || '').trim()
    let query = ProductCategory.query()
      .preload('parent')
      .withCount('products')
      .orderBy('sequence', 'asc')
      .orderBy('name', 'asc')
    if (q) query = query.whereILike('name', `%${q}%`)

    if (request.input('export') === 'csv') {
      const rows = await query
      return sendCsvExport(
        response,
        'urun-kategorileri',
        [
          { header: 'Kod', value: (c) => c.code || '' },
          { header: 'Kategori Adı', value: (c) => c.name },
          { header: 'Üst Kategori', value: (c) => (c.parent ? c.parent.name : 'Ana Kategori') },
          { header: 'Bağlı Ürün', value: (c) => Number(c.$extras.products_count || 0) },
        ],
        rows
      )
    }

    const [paginated, allCategories] = await Promise.all([
      paginateQuery(query, parsePagination(request, 25)),
      ProductCategory.query().orderBy('sequence', 'asc').orderBy('name', 'asc'),
    ])

    return view.render('product::categories_list', {
      categories: paginated.data.map((c) => ({
        id: c.id,
        name: c.name,
        code: c.code,
        description: c.description,
        parentId: c.parentId,
        parentName: c.parent ? c.parent.name : null,
        sequence: c.sequence,
        productCount: Number(c.$extras.products_count || 0),
      })),
      allCategories,
      pagination: paginated.meta,
      stats: {
        total: allCategories.length,
        rootCount: allCategories.filter((c) => !c.parentId).length,
        subCount: allCategories.filter((c) => Boolean(c.parentId)).length,
      },
    })
  }

  async createCategory({ view }: HttpContext) {
    const allCategories = await ProductCategory.query().orderBy('name', 'asc')
    return view.render('product::categories_form', { category: null, allCategories })
  }

  async storeCategory({ request, response, session }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Kategori adı zorunludur.')
      return response.redirect('/product/categories')
    }

    await ProductCategory.create({
      name,
      code: String(request.input('code', '')).trim().toUpperCase() || null,
      description: String(request.input('description', '')).trim() || null,
      parentId: Number(request.input('parent_id')) || null,
      sequence: Number(request.input('sequence')) || 10,
      isActive: true,
    })

    session.flash('success', `"${name}" kategorisi oluşturuldu.`)
    return response.redirect('/product/categories')
  }

  async showCategory({ view, params, response, session }: HttpContext) {
    const id = Number(params.id)
    const [category, allCategories] = await Promise.all([
      ProductCategory.query().where('id', id).withCount('products').first(),
      ProductCategory.query().whereNot('id', id).orderBy('name', 'asc'),
    ])
    if (!category) {
      session.flash('error', 'Kategori bulunamadı.')
      return response.redirect('/product/categories')
    }
    return view.render('product::categories_form', {
      category: {
        id: category.id,
        name: category.name,
        code: category.code,
        description: category.description,
        parentId: category.parentId,
        sequence: category.sequence,
        productCount: Number(category.$extras.products_count || 0),
      },
      allCategories,
    })
  }

  async updateCategory({ params, request, response, session }: HttpContext) {
    const category = await ProductCategory.find(Number(params.id))
    if (!category) return response.redirect('/product/categories')

    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Kategori adı zorunludur.')
      return response.redirect().back()
    }

    const parentId = Number(request.input('parent_id')) || null
    category.name = name
    category.code = String(request.input('code', '')).trim().toUpperCase() || null
    category.description = String(request.input('description', '')).trim() || null
    category.parentId = parentId !== category.id ? parentId : null
    category.sequence = Number(request.input('sequence')) || 10
    await category.save()

    session.flash('success', `"${category.name}" güncellendi.`)
    return response.redirect('/product/categories')
  }

  async destroyCategory({ params, response, session }: HttpContext) {
    const category = await ProductCategory.query()
      .where('id', Number(params.id))
      .preload('products')
      .preload('children')
      .first()

    if (!category) return response.redirect('/product/categories')
    if (category.products.length > 0) {
      session.flash(
        'error',
        `Bu kategoriye bağlı ${category.products.length} ürün bulunuyor. Önce ürünlerin kategorisini değiştirin.`
      )
      return response.redirect('/product/categories')
    }
    if (category.children.length > 0) {
      session.flash(
        'error',
        `Bu kategorinin ${category.children.length} alt kategorisi var. Önce alt kategorileri taşıyın.`
      )
      return response.redirect('/product/categories')
    }

    const name = category.name
    await category.delete()
    session.flash('info', `"${name}" kategorisi silindi.`)
    return response.redirect('/product/categories')
  }

  // ── 4. TYPED ATTRIBUTES & VALUES (/product/attributes) ────────────────────
  async attributes({ view }: HttpContext) {
    const attributes = await ProductAttribute.query()
      .preload('values', (vq) => vq.orderBy('sequence', 'asc').orderBy('id', 'asc'))
      .orderBy('sequence', 'asc')
      .orderBy('id', 'asc')

    const totalValues = attributes.reduce((sum, a) => sum + (a.values ? a.values.length : 0), 0)

    return view.render('product::attributes', {
      attributes,
      dataTypes: ATTRIBUTE_DATA_TYPES,
      attributeGroups: ATTRIBUTE_GROUPS,
      stats: {
        totalAttributes: attributes.length,
        totalValues,
        variantDimensions: attributes.filter((a) => a.isVariantDimension).length,
      },
    })
  }

  async storeAttribute({ request, response, session }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Nitelik adı zorunludur.')
      return response.redirect('/product/attributes')
    }

    await ProductAttribute.create({
      name,
      code: String(request.input('code', '')).trim().toUpperCase() || null,
      dataType: String(request.input('data_type', 'select')).trim() || 'select',
      attributeGroup:
        String(request.input('attribute_group', 'Teknik Özellikler')).trim() || 'Teknik Özellikler',
      unit: String(request.input('unit', '')).trim() || null,
      isVariantDimension:
        request.input('is_variant_dimension') === '1' ||
        request.input('is_variant_dimension') === 'on',
      isRequired: request.input('is_required') === '1' || request.input('is_required') === 'on',
      sequence: Number(request.input('sequence')) || 10,
    })

    session.flash('success', `"${name}" niteliği eklendi.`)
    return response.redirect('/product/attributes')
  }

  async updateAttribute({ params, request, response, session }: HttpContext) {
    const attr = await ProductAttribute.find(Number(params.id))
    if (!attr) return response.redirect('/product/attributes')

    const name = String(request.input('name', '')).trim()
    if (name) attr.name = name
    attr.code = String(request.input('code', '')).trim().toUpperCase() || null
    attr.dataType = String(request.input('data_type', attr.dataType)).trim() || 'select'
    attr.attributeGroup =
      String(request.input('attribute_group', attr.attributeGroup)).trim() || 'Teknik Özellikler'
    attr.unit = String(request.input('unit', '')).trim() || null
    attr.isVariantDimension =
      request.input('is_variant_dimension') === '1' ||
      request.input('is_variant_dimension') === 'on'
    attr.sequence = Number(request.input('sequence')) || attr.sequence
    await attr.save()

    session.flash('success', `"${attr.name}" niteliği güncellendi.`)
    return response.redirect('/product/attributes')
  }

  async storeAttributeValue({ request, response, session }: HttpContext) {
    const attributeId = Number(request.input('attribute_id'))
    const name = String(request.input('name', '')).trim()
    if (!attributeId || !name) {
      session.flash('error', 'Nitelik ve değer adı zorunludur.')
      return response.redirect('/product/attributes')
    }

    await ProductAttributeValue.create({
      attributeId,
      name,
      colorCode: String(request.input('color_code', '')).trim() || null,
      sequence: Number(request.input('sequence')) || 10,
    })

    session.flash('success', `"${name}" seçeneği eklendi.`)
    return response.redirect('/product/attributes')
  }

  async updateAttributeValue({ params, request, response, session }: HttpContext) {
    const val = await ProductAttributeValue.find(Number(params.valId))
    if (!val) return response.redirect('/product/attributes')

    const name = String(request.input('name', '')).trim()
    if (name) val.name = name
    val.colorCode = String(request.input('color_code', '')).trim() || null
    val.sequence = Number(request.input('sequence')) || val.sequence
    await val.save()

    session.flash('success', `"${val.name}" seçeneği güncellendi.`)
    return response.redirect('/product/attributes')
  }

  async deleteAttributeValue({ params, response, session }: HttpContext) {
    const val = await ProductAttributeValue.find(Number(params.valId))
    if (val) {
      const name = val.name
      await val.delete()
      session.flash('info', `"${name}" seçeneği silindi.`)
    }
    return response.redirect('/product/attributes')
  }

  async deleteAttribute({ params, response, session }: HttpContext) {
    const attr = await ProductAttribute.find(Number(params.id))
    if (attr) {
      const name = attr.name
      await ProductAttributeValue.query().where('attribute_id', attr.id).delete()
      await attr.delete()
      session.flash('info', `"${name}" niteliği ve bağlı seçenekleri silindi.`)
    }
    return response.redirect('/product/attributes')
  }

  // ── 5. PRICELISTS & RULES (/product/pricelists) ───────────────────────────
  async pricelists({ view }: HttpContext) {
    const [pricelists, products] = await Promise.all([
      ProductPricelist.query()
        .preload('items', (q) => q.preload('product').orderBy('id', 'desc'))
        .orderBy('id', 'asc'),
      ProductTemplate.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    return view.render('product::pricelists', {
      pricelists,
      products,
      stats: {
        total: pricelists.length,
        active: pricelists.filter((p) => p.isActive).length,
        totalRules: pricelists.reduce((sum, p) => sum + (p.items ? p.items.length : 0), 0),
      },
    })
  }

  async storePricelist({ request, response, session }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Fiyat listesi adı zorunludur.')
      return response.redirect('/product/pricelists')
    }
    const baseCurrency = await currencyService.getBaseCurrency()
    const currency = String(request.input('currency') || baseCurrency.code)
      .trim()
      .toUpperCase()
    const discountPolicy = isPricelistDiscountPolicy(request.input('discount_policy'))
      ? request.input('discount_policy')
      : 'with_discount'

    await ProductPricelist.create({
      name,
      code: String(request.input('code', '')).trim().toUpperCase() || null,
      currency,
      discountPolicy,
      isActive: true,
      notes: String(request.input('notes', '')).trim() || null,
    })

    session.flash('success', `"${name}" fiyat listesi oluşturuldu.`)
    return response.redirect('/product/pricelists')
  }

  async updatePricelist({ params, request, response, session }: HttpContext) {
    const pl = await ProductPricelist.find(Number(params.id))
    if (!pl) return response.redirect('/product/pricelists')
    if (request.input('toggle_active') === '1') {
      pl.isActive = !pl.isActive
      await pl.save()
      session.flash('success', `"${pl.name}" ${pl.isActive ? 'aktif' : 'pasif'} yapıldı.`)
      return response.redirect('/product/pricelists')
    }
    const name = String(request.input('name', '')).trim()
    if (name) pl.name = name
    pl.code = String(request.input('code', '')).trim().toUpperCase() || null
    pl.notes = String(request.input('notes', '')).trim() || null
    await pl.save()
    session.flash('success', `"${pl.name}" güncellendi.`)
    return response.redirect('/product/pricelists')
  }

  async storePricelistItem({ request, response, session }: HttpContext) {
    const pricelistId = Number(request.input('pricelist_id'))
    if (!pricelistId) return response.redirect('/product/pricelists')

    const computePrice = isPricelistComputePrice(request.input('compute_price'))
      ? request.input('compute_price')
      : 'percentage'

    await PricelistItem.create({
      pricelistId,
      productId: Number(request.input('product_id')) || null,
      categoryId: null,
      minQuantity: Math.max(1, Number(request.input('min_quantity')) || 1),
      computePrice,
      percentDiscount: Math.max(0, Math.min(100, Number(request.input('percent_discount')) || 0)),
      fixedPrice: Math.max(0, Number(request.input('fixed_price')) || 0),
    })

    session.flash('success', 'Fiyat kuralı eklendi.')
    return response.redirect('/product/pricelists')
  }

  async deletePricelistItem({ params, response, session }: HttpContext) {
    const item = await PricelistItem.find(Number(params.itemId))
    if (item) {
      await item.delete()
      session.flash('info', 'Fiyat kuralı silindi.')
    }
    return response.redirect('/product/pricelists')
  }

  async deletePricelist({ params, response, session }: HttpContext) {
    const pl = await ProductPricelist.find(Number(params.id))
    if (pl) {
      const name = pl.name
      await PricelistItem.query().where('pricelist_id', pl.id).delete()
      await pl.delete()
      session.flash('info', `"${name}" fiyat listesi silindi.`)
    }
    return response.redirect('/product/pricelists')
  }

  // ── 6. UNITS OF MEASURE (/product/uoms) ───────────────────────────────────
  async uoms({ view }: HttpContext) {
    let categories = await UomCategory.query()
      .preload('uoms', (q) => q.orderBy('id', 'asc'))
      .orderBy('id', 'asc')

    if (categories.length === 0) {
      const defaults: Array<{
        name: string
        uoms: Array<{ name: string; uomType: 'reference' | 'bigger' | 'smaller'; factor: number }>
      }> = [
        {
          name: 'Adet & Ambalaj',
          uoms: [
            { name: 'Adet', uomType: 'reference', factor: 1 },
            { name: 'Kutu (12 Adet)', uomType: 'bigger', factor: 12 },
            { name: 'Koli (24 Adet)', uomType: 'bigger', factor: 24 },
          ],
        },
        {
          name: 'Ağırlık',
          uoms: [
            { name: 'Kilogram (kg)', uomType: 'reference', factor: 1 },
            { name: 'Gram (g)', uomType: 'smaller', factor: 1000 },
            { name: 'Ton', uomType: 'bigger', factor: 1000 },
          ],
        },
        {
          name: 'Uzunluk',
          uoms: [
            { name: 'Metre (m)', uomType: 'reference', factor: 1 },
            { name: 'Santimetre (cm)', uomType: 'smaller', factor: 100 },
            { name: 'Milimetre (mm)', uomType: 'smaller', factor: 1000 },
          ],
        },
        {
          name: 'Hacim',
          uoms: [
            { name: 'Litre (L)', uomType: 'reference', factor: 1 },
            { name: 'Mililitre (mL)', uomType: 'smaller', factor: 1000 },
          ],
        },
        {
          name: 'Zaman & Hizmet',
          uoms: [
            { name: 'Saat', uomType: 'reference', factor: 1 },
            { name: 'Gün', uomType: 'bigger', factor: 8 },
          ],
        },
      ]

      for (const catDef of defaults) {
        const cat = await UomCategory.create({ name: catDef.name })
        for (const u of catDef.uoms) {
          await Uom.create({
            name: u.name,
            categoryId: cat.id,
            uomType: u.uomType,
            factor: u.factor,
            rounding: 0.01,
            active: true,
          })
        }
      }

      categories = await UomCategory.query()
        .preload('uoms', (q) => q.orderBy('id', 'asc'))
        .orderBy('id', 'asc')
    }

    const totalUoms = categories.reduce((sum, c) => sum + (c.uoms ? c.uoms.length : 0), 0)
    return view.render('product::uoms', { categories, totalUoms })
  }

  async storeUomCategory({ request, response, session }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Kategori adı zorunludur.')
      return response.redirect('/product/uoms')
    }
    await UomCategory.create({ name })
    session.flash('success', `"${name}" birim kategorisi oluşturuldu.`)
    return response.redirect('/product/uoms')
  }

  async storeUom({ request, response, session }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    const categoryId = Number(request.input('category_id'))
    if (!name || !categoryId) {
      session.flash('error', 'Birim adı ve kategori zorunludur.')
      return response.redirect('/product/uoms')
    }
    const rawType = String(request.input('uom_type', 'bigger')).trim()
    const uomType = rawType === 'reference' || rawType === 'smaller' ? rawType : 'bigger'

    await Uom.create({
      name,
      categoryId,
      uomType,
      factor: Math.max(0.0001, Number(request.input('ratio')) || 1),
      rounding: Math.max(0.0001, Number(request.input('rounding')) || 0.01),
      active: true,
    })

    session.flash('success', `"${name}" ölçü birimi eklendi.`)
    return response.redirect('/product/uoms')
  }

  async updateUom({ params, request, response, session }: HttpContext) {
    const uom = await Uom.find(Number(params.id))
    if (!uom) return response.redirect('/product/uoms')

    if (request.input('toggle_active') === '1') {
      uom.active = !uom.active
      await uom.save()
      session.flash('success', `"${uom.name}" ${uom.active ? 'aktif' : 'pasif'} yapıldı.`)
      return response.redirect('/product/uoms')
    }

    const name = String(request.input('name', '')).trim()
    if (name) uom.name = name
    const rawType = String(request.input('uom_type', uom.uomType)).trim()
    if (rawType === 'reference' || rawType === 'bigger' || rawType === 'smaller') {
      uom.uomType = rawType
    }
    if (request.input('ratio') !== undefined) {
      uom.factor = Math.max(0.0001, Number(request.input('ratio')) || 1)
    }
    if (request.input('rounding') !== undefined) {
      uom.rounding = Math.max(0.0001, Number(request.input('rounding')) || 0.01)
    }
    await uom.save()
    session.flash('success', `"${uom.name}" güncellendi.`)
    return response.redirect('/product/uoms')
  }

  async destroyUom({ params, response, session }: HttpContext) {
    const uom = await Uom.find(Number(params.id))
    if (!uom) return response.redirect('/product/uoms')

    const used = await ProductTemplate.query()
      .where('uom_id', uom.id)
      .orWhere('purchase_uom_id', uom.id)
      .count('* as total')
    if (Number(used[0]?.$extras?.total || 0) > 0) {
      session.flash('error', `"${uom.name}" ürünlerde kullanılıyor; silmek yerine pasife alın.`)
      return response.redirect('/product/uoms')
    }

    const name = uom.name
    await uom.delete()
    session.flash('info', `"${name}" silindi.`)
    return response.redirect('/product/uoms')
  }
}

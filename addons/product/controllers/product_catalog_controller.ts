import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import fs from 'node:fs/promises'
import db from '@adonisjs/lucid/services/db'
import ProductTemplate from '../models/product_template.ts'
import ProductItemTemplate from '../models/product_item_template.ts'
import ProductVariant from '../models/product_variant.ts'
import ProductCategory from '../models/product_category.ts'
import ProductAttribute from '../models/product_attribute.ts'
import ProductAttributeEntry from '../models/product_attribute_entry.ts'
import ProductSupplierInfo from '../models/product_supplier_info.ts'
import ProductBarcode from '../models/product_barcode.ts'
import ProductRevision from '../models/product_revision.ts'
import ProductRelation from '../models/product_relation.ts'
import ProductChannel from '../models/product_channel.ts'
import ProductLifecycleLog from '../models/product_lifecycle_log.ts'
import ProductSetting from '../models/product_setting.ts'
import Uom from '../models/uom.ts'
import Contact from '../../contacts/models/contact.ts'
import Company from '../../base/models/company.ts'
import productGovernanceService from '../services/product_governance_service.ts'
import productReleaseService from '../services/product_release_service.ts'
import { ProductLifecycleEngine } from '../domain/product_lifecycle_engine.ts'
import { ProductDataQualityEngine } from '../domain/product_data_quality_engine.ts'
import { validateProductBarcode } from '../domain/barcode_validator.ts'
import stockService from '../../stock/services/stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { roundMoney } from '../../../app/utils/money.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'
import {
  type ProductType,
  type ProductStatus,
  type ProductTrackingType,
  PRODUCT_TYPE_DEFINITIONS,
  PRODUCT_LIFECYCLE_DEFINITIONS,
  PRODUCT_RELATION_TYPES,
  PRODUCT_CHANNELS,
  isProductType,
  isProductStatus,
  isProductLifecycleStage,
  isProductTrackingType,
} from '../domain/constants.ts'

function cleanOptStr(val: unknown): string | null {
  if (val === null || val === undefined) return null
  const s = String(val).trim()
  return !s || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined' ? null : s
}

export default class ProductCatalogController {
  /**
   * GET /product — Enterprise Product Catalog (Table · Gallery · PLM Kanban)
   */
  async index({ view, request, response }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()
    const roleFilter = request.input('role', 'all')
    const rawType = request.input('type', 'all')
    const typeFilter = isProductType(rawType) ? rawType : 'all'
    const rawLifecycle = request.input('lifecycle', 'all')
    const lifecycleFilter = isProductLifecycleStage(rawLifecycle) ? rawLifecycle : 'all'
    const categoryFilter = request.input('category', '')
    const rawView = String(request.input('view', 'table') || 'table')
    const viewMode = ['table', 'grid', 'board'].includes(rawView) ? rawView : 'table'

    let query = ProductTemplate.query().preload('category').preload('uom').orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((b) => {
        b.whereILike('name', `%${searchQuery}%`)
          .orWhereILike('internal_ref', `%${searchQuery}%`)
          .orWhereILike('barcode', `%${searchQuery}%`)
          .orWhereILike('brand', `%${searchQuery}%`)
      })
    }
    if (roleFilter === 'sold') query = query.where('can_be_sold', true)
    else if (roleFilter === 'purchased') query = query.where('can_be_purchased', true)
    if (typeFilter !== 'all') query = query.where('type', typeFilter)
    if (lifecycleFilter !== 'all') query = query.where('lifecycle_stage', lifecycleFilter)
    if (categoryFilter && !Number.isNaN(Number(categoryFilter))) {
      query = query.where('category_id', Number(categoryFilter))
    }

    if (request.input('export') === 'csv') {
      const [allRows, stockMap] = await Promise.all([query, stockService.getStockOnHandMap()])
      return sendCsvExport(
        response,
        'urun-katalogu',
        [
          { header: 'ID', value: (p) => p.id },
          { header: 'Ürün Adı', value: (p) => p.name },
          { header: 'SKU', value: (p) => p.internalRef || '' },
          { header: 'Marka', value: (p) => p.brand || '' },
          { header: 'Barkod', value: (p) => p.barcode || p.gtin || '' },
          { header: 'Kategori', value: (p) => (p.category ? p.category.name : 'Kategorisiz') },
          { header: 'Tür', value: (p) => p.typeMeta.label },
          { header: 'Birim', value: (p) => (p.uom ? p.uom.name : 'Adet') },
          { header: 'Satış Fiyatı', value: (p) => Number(p.price || 0) },
          { header: 'Maliyet', value: (p) => Number(p.cost || 0) },
          { header: 'Marj (%)', value: (p) => p.marginPercent },
          {
            header: 'Stok',
            value: (p) => (p.isService ? 'Hizmet' : stockMap.get(p.id) || 0),
          },
          { header: 'Yaşam Döngüsü', value: (p) => p.lifecycleMeta.label },
        ],
        allRows
      )
    }

    const perPage = viewMode === 'board' ? 60 : viewMode === 'grid' ? 24 : 20
    const [
      paginated,
      allProducts,
      stockMap,
      categories,
      uoms,
      itemTemplates,
      barcodeRows,
      supplierRows,
    ] = await Promise.all([
      paginateQuery(query, parsePagination(request, perPage)),
      ProductTemplate.query(),
      stockService.getStockOnHandMap(),
      ProductCategory.query().orderBy('name', 'asc'),
      Uom.query().where('active', true).orderBy('id', 'asc'),
      ProductItemTemplate.query().where('is_active', true).orderBy('name', 'asc'),
      db.from('product_barcodes').select('product_id').count('* as total').groupBy('product_id'),
      db
        .from('product_supplier_infos')
        .select('product_id')
        .count('* as total')
        .groupBy('product_id'),
    ])

    const barcodeMap = new Map<number, number>(
      barcodeRows.map((r) => [Number(r.product_id), Number(r.total || 0)])
    )
    const supplierMap = new Map<number, number>(
      supplierRows.map((r) => [Number(r.product_id), Number(r.total || 0)])
    )

    const catalogStats = {
      total: allProducts.length,
      storable: allProducts.filter((p) => p.typeMeta.isStockTracked).length,
      service: allProducts.filter((p) => !p.typeMeta.isPhysical).length,
      lowStock: allProducts.filter(
        (p) =>
          p.typeMeta.isStockTracked &&
          Number(p.minStockQty || 0) > 0 &&
          (stockMap.get(p.id) || 0) <= Number(p.minStockQty)
      ).length,
      inReview: allProducts.filter((p) => (p.lifecycleStage || 'active') === 'in_review').length,
    }

    const products = paginated.data.map((p) => {
      const quality = ProductDataQualityEngine.evaluate({
        name: p.name,
        internalRef: p.internalRef,
        categoryId: p.categoryId,
        uomId: p.uomId,
        brand: p.brand,
        description: p.description,
        price: Number(p.price || 0),
        cost: Number(p.cost || 0),
        taxRate: Number(p.taxRate ?? 20),
        type: p.type,
        canBeSold: Boolean(p.canBeSold),
        canBePurchased: Boolean(p.canBePurchased),
        barcode: p.barcode,
        gtin: p.gtin,
        hsCode: p.hsCode,
        weightKg: p.weightKg ? Number(p.weightKg) : null,
        barcodesCount: barcodeMap.get(p.id) || 0,
        suppliersCount: supplierMap.get(p.id) || 0,
      })

      return {
        id: p.id,
        name: p.name,
        imageUrl: p.imageUrl,
        brand: p.brand,
        category: p.category ? p.category.name : 'Kategorisiz',
        uomName: p.uom ? p.uom.name : 'Adet',
        price: Number(p.price || 0),
        cost: Number(p.cost || 0),
        taxRate: Number(p.taxRate ?? 20),
        marginPercent: p.marginPercent,
        internalRef: p.internalRef,
        barcode: p.barcode,
        stock: p.isService ? null : stockMap.get(p.id) || 0,
        minStockQty: Number(p.minStockQty || 0),
        status: p.status,
        lifecycleStage: p.lifecycleStage || 'active',
        lifecycleMeta: p.lifecycleMeta,
        canBeSold: Boolean(p.canBeSold),
        canBePurchased: Boolean(p.canBePurchased),
        type: p.type || 'storable',
        typeLabel: p.typeMeta.label,
        typeIcon: p.typeMeta.icon,
        sapCode: p.typeMeta.sapCode,
        qualityScore: quality.overallScore,
        qualityGrade: quality.grade,
      }
    })

    const lifecycleColumns = Object.values(PRODUCT_LIFECYCLE_DEFINITIONS).map((stageDef) => {
      const items = products.filter((p) => p.lifecycleStage === stageDef.code)
      return { ...stageDef, items, count: items.length }
    })

    return view.render('product::list', {
      products,
      catalogStats,
      pagination: paginated.meta,
      categories,
      uoms,
      itemTemplates,
      productTypes: Object.values(PRODUCT_TYPE_DEFINITIONS),
      lifecycleDefinitions: Object.values(PRODUCT_LIFECYCLE_DEFINITIONS),
      lifecycleColumns,
      viewMode,
      searchQuery,
      roleFilter,
      typeFilter,
      lifecycleFilter,
      categoryFilter,
    })
  }

  /**
   * GET /product/create — New Product Master Card (supports ?template_id=X)
   */
  async create({ view, request }: HttpContext) {
    const templateId = Number(request.input('template_id')) || null
    const [categories, attributes, uoms, suppliers, companies, params, itemTemplate] =
      await Promise.all([
        ProductCategory.query().orderBy('name', 'asc'),
        ProductAttribute.query().preload('values').orderBy('sequence', 'asc'),
        Uom.query().where('active', true).orderBy('id', 'asc'),
        Contact.query().where('is_supplier', true).orderBy('name', 'asc'),
        Company.query().orderBy('name', 'asc'),
        ProductSetting.getAllParameters(),
        templateId ? ProductItemTemplate.find(templateId) : Promise.resolve(null),
      ])

    return view.render('product::form', {
      product: {
        canBeSold: itemTemplate ? itemTemplate.defaultCanBeSold : true,
        canBePurchased: itemTemplate ? itemTemplate.defaultCanBePurchased : true,
        type: itemTemplate ? itemTemplate.defaultType : params.default_product_type || 'storable',
        categoryId: itemTemplate ? itemTemplate.defaultCategoryId : null,
        uomId: itemTemplate ? itemTemplate.defaultUomId : null,
        itemTemplateId: itemTemplate ? itemTemplate.id : null,
        status: 'active',
        lifecycleStage: itemTemplate
          ? itemTemplate.defaultLifecycleStage
          : params.default_lifecycle_stage || 'active',
        costingMethod: itemTemplate
          ? itemTemplate.defaultCostingMethod
          : params.default_costing_method || 'avco',
        trackingType: itemTemplate
          ? itemTemplate.defaultTrackingType
          : params.default_tracking_type || 'none',
        taxRate: itemTemplate ? itemTemplate.defaultTaxRate : Number(params.default_tax_rate || 20),
        warrantyMonths: itemTemplate
          ? itemTemplate.defaultWarrantyMonths
          : Number(params.default_warranty_months || 24),
        countryOfOrigin: params.default_country_of_origin || 'Türkiye',
        leadTimeDays: Number(params.default_lead_time_days || 3),
        price: 0,
        cost: 0,
      },
      categories,
      attributes,
      uoms,
      suppliers,
      supplierOptions: [],
      relatedProductOptions: [],
      companies,
      supplierInfos: [],
      barcodes: [],
      revisions: [],
      relations: [],
      releases: [],
      specEntries: [],
      channels: [],
      publishedChannelCodes: [],
      lifecycleLogs: [],
      qualityReport: null,
      duplicates: [],
      allowedTransitions: [],
      lifecycleDefinitions: Object.values(PRODUCT_LIFECYCLE_DEFINITIONS),
      allProducts: [],
      productTypes: Object.values(PRODUCT_TYPE_DEFINITIONS),
      relationTypes: Object.values(PRODUCT_RELATION_TYPES),
      channelDefinitions: Object.values(PRODUCT_CHANNELS),
      stats: { onHand: 0, salesCount: 0, purchasesCount: 0, variantsCount: 0 },
      variants: [],
      minMarginAlert: Number(params.min_margin_alert_pct || 10),
    })
  }

  /**
   * POST /product — Store Global Product Master
   */
  async store({ request, response, session }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Ürün adı zorunludur.')
      return response.redirect().back()
    }

    const params = await ProductSetting.getAllParameters()
    const type: ProductType = isProductType(request.input('type'))
      ? request.input('type')
      : 'storable'
    const status: ProductStatus = isProductStatus(request.input('status'))
      ? request.input('status')
      : 'active'
    const trackingType: ProductTrackingType = isProductTrackingType(request.input('tracking_type'))
      ? request.input('tracking_type')
      : 'none'

    let internalRef = cleanOptStr(request.input('internal_ref'))
    if (!internalRef && params.sku_auto_generate === '1') {
      const countRes = await db.from('product_templates').count('* as total')
      const seq = Number(countRes[0]?.total || 0) + 1
      internalRef = `${params.sku_prefix || 'PRD'}-${String(seq).padStart(4, '0')}`
    }

    const product = await ProductTemplate.create({
      name,
      categoryId: Number(request.input('category_id')) || null,
      itemTemplateId: Number(request.input('item_template_id')) || null,
      price: Math.max(0, Number(request.input('price')) || 0),
      cost: Math.max(0, Number(request.input('cost')) || 0),
      internalRef,
      barcode: cleanOptStr(request.input('barcode')),
      description: cleanOptStr(request.input('description')),
      status,
      canBeSold:
        request.input('can_be_sold') === '1' ||
        request.input('can_be_sold') === 'on' ||
        request.input('can_be_sold') === true,
      canBePurchased:
        request.input('can_be_purchased') === '1' ||
        request.input('can_be_purchased') === 'on' ||
        request.input('can_be_purchased') === true,
      type,
      trackingType,
      useExpirationDate:
        request.input('use_expiration_date') === '1' ||
        request.input('use_expiration_date') === 'on',
      shelfLifeDays: Math.max(0, Number(request.input('shelf_life_days')) || 0),
      alertDays: Math.max(0, Number(request.input('alert_days')) || 0),
      removalDays: Math.max(0, Number(request.input('removal_days')) || 0),
      uomId: Number(request.input('uom_id')) || null,
      purchaseUomId: Number(request.input('purchase_uom_id')) || null,
      brand: String(request.input('brand', '')).trim() || null,
      manufacturerPartNo: String(request.input('manufacturer_part_no', '')).trim() || null,
      gtin: String(request.input('gtin', '')).trim() || null,
      hsCode: String(request.input('hs_code', '')).trim() || null,
      countryOfOrigin:
        String(
          request.input('country_of_origin', params.default_country_of_origin || 'Türkiye')
        ).trim() || 'Türkiye',
      taxRate: Math.min(
        100,
        Math.max(0, Number(request.input('tax_rate', params.default_tax_rate || 20)) || 0)
      ),
      costingMethod:
        String(request.input('costing_method', params.default_costing_method || 'avco')).trim() ||
        'avco',
      weightKg: request.input('weight_kg') ? Number(request.input('weight_kg')) : null,
      volumeM3: request.input('volume_m3') ? Number(request.input('volume_m3')) : null,
      leadTimeDays: Math.max(0, Number(request.input('lead_time_days')) || 0),
      minStockQty: Math.max(0, Number(request.input('min_stock_qty')) || 0),
      maxStockQty: Math.max(0, Number(request.input('max_stock_qty')) || 0),
      reorderQty: Math.max(0, Number(request.input('reorder_qty')) || 0),
      lifecycleStage:
        String(
          request.input('lifecycle_stage', params.default_lifecycle_stage || 'active')
        ).trim() || 'active',
      warrantyMonths: Math.max(0, Number(request.input('warranty_months', 24)) || 0),
    })

    const initialQty = Number(request.input('initial_stock'))
    if (product.isStorable && initialQty > 0) {
      const sysLocs = await stockService.getSystemLocations()
      await stockService.recordMove({
        reference: `INIT-${product.id}`,
        productId: product.id,
        productName: product.name,
        sourceLocationId: sysLocs.supplier.id,
        destinationLocationId: sysLocs.internal.id,
        quantity: initialQty,
        status: 'done',
      })
    }

    await audit.log({
      module: 'product',
      action: 'Ürün Oluşturuldu',
      summary: `"${product.name}" ürün kataloğuna eklendi.`,
      entityType: 'product',
      entityId: product.id,
    })

    session.flash('success', `"${product.name}" başarıyla oluşturuldu.`)
    return response.redirect(`/product/${product.id}`)
  }

  /**
   * GET /product/:id — 360° SAP / Dynamics 365 Product Master Workspace
   */
  async show({ view, params, response, session }: HttpContext) {
    const productId = Number(params.id)
    const [
      product,
      categories,
      attributes,
      variants,
      uoms,
      suppliers,
      companies,
      supplierInfos,
      barcodes,
      revisions,
      relations,
      releases,
      specEntries,
      channels,
      lifecycleLogs,
      allProducts,
      qualityReport,
      stockMap,
      settingsMap,
    ] = await Promise.all([
      ProductTemplate.query().where('id', productId).preload('category').preload('uom').first(),
      ProductCategory.query().orderBy('name', 'asc'),
      ProductAttribute.query().preload('values').orderBy('sequence', 'asc'),
      ProductVariant.query().where('product_id', productId).orderBy('id', 'asc'),
      Uom.query().where('active', true).orderBy('id', 'asc'),
      Contact.query().where('is_supplier', true).orderBy('name', 'asc'),
      Company.query().orderBy('name', 'asc'),
      ProductSupplierInfo.query()
        .where('product_id', productId)
        .orderBy('is_preferred', 'desc')
        .orderBy('price', 'asc'),
      ProductBarcode.query().where('product_id', productId).orderBy('id', 'asc'),
      ProductRevision.query().where('product_id', productId).orderBy('id', 'desc'),
      ProductRelation.query()
        .where('product_id', productId)
        .preload('relatedProduct')
        .orderBy('id', 'desc'),
      productReleaseService.listReleases(productId),
      ProductAttributeEntry.query().where('product_id', productId).preload('attribute'),
      ProductChannel.query().where('product_id', productId),
      ProductLifecycleLog.query().where('product_id', productId).orderBy('id', 'desc').limit(10),
      ProductTemplate.query()
        .whereNot('id', productId)
        .orderBy('name', 'asc')
        .select('id', 'name', 'internal_ref'),
      productGovernanceService.evaluateProductQuality(productId),
      stockService.getStockOnHandMap(),
      ProductSetting.getAllParameters(),
    ])

    if (!product) {
      session.flash('error', 'Ürün bulunamadı.')
      return response.redirect('/product')
    }

    let salesCount = 0
    let purchasesCount = 0
    try {
      const [sRes, pRes] = await Promise.all([
        db.from('sales_order_lines').where('product_id', product.id).count('* as total'),
        db.from('purchase_order_lines').where('product_id', product.id).count('* as total'),
      ])
      salesCount = Number(sRes[0]?.total || 0)
      purchasesCount = Number(pRes[0]?.total || 0)
    } catch {
      // Tables may not exist in isolated runs
    }

    const duplicates = await productGovernanceService.findPotentialDuplicates({
      name: product.name,
      internalRef: product.internalRef,
      barcode: product.barcode,
      excludeId: product.id,
    })

    const allowedTransitions = ProductLifecycleEngine.getAllowedTransitions(
      product.lifecycleStage || 'active'
    ).map((code) => PRODUCT_LIFECYCLE_DEFINITIONS[code])

    const publishedChannelCodes = channels.filter((c) => c.isPublished).map((c) => c.channelCode)

    return view.render('product::form', {
      product,
      categories,
      attributes,
      variants,
      uoms,
      suppliers,
      supplierOptions: suppliers.map((s) => ({
        value: String(s.id),
        label: s.name,
        sublabel: s.email || s.phone || '',
      })),
      relatedProductOptions: allProducts.map((ap) => ({
        value: String(ap.id),
        label: ap.name,
        sublabel: ap.internalRef || '',
      })),
      companies,
      supplierInfos,
      barcodes,
      revisions,
      relations,
      releases,
      specEntries,
      channels,
      publishedChannelCodes,
      lifecycleLogs,
      allProducts,
      qualityReport,
      duplicates,
      allowedTransitions,
      lifecycleDefinitions: Object.values(PRODUCT_LIFECYCLE_DEFINITIONS),
      productTypes: Object.values(PRODUCT_TYPE_DEFINITIONS),
      relationTypes: Object.values(PRODUCT_RELATION_TYPES),
      channelDefinitions: Object.values(PRODUCT_CHANNELS),
      stats: {
        onHand: product.isService ? 0 : stockMap.get(product.id) || 0,
        salesCount,
        purchasesCount,
        variantsCount: variants.length,
      },
      minMarginAlert: Number(settingsMap.min_margin_alert_pct || 10),
    })
  }

  /**
   * POST /product/:id — Update Product Master
   */
  async update({ params, request, response, session }: HttpContext) {
    const product = await ProductTemplate.find(Number(params.id))
    if (!product) {
      session.flash('error', 'Ürün bulunamadı.')
      return response.redirect('/product')
    }

    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Ürün adı zorunludur.')
      return response.redirect(`/product/${product.id}`)
    }

    product.name = name
    product.categoryId = Number(request.input('category_id')) || null
    product.price = Math.max(0, Number(request.input('price')) || 0)
    product.cost = Math.max(0, Number(request.input('cost')) || 0)
    product.internalRef = cleanOptStr(request.input('internal_ref'))
    product.barcode = cleanOptStr(request.input('barcode'))
    product.description = cleanOptStr(request.input('description'))
    product.status = isProductStatus(request.input('status'))
      ? request.input('status')
      : product.status
    product.type = isProductType(request.input('type')) ? request.input('type') : product.type
    product.trackingType = isProductTrackingType(request.input('tracking_type'))
      ? request.input('tracking_type')
      : product.trackingType
    product.canBeSold =
      request.input('can_be_sold') === '1' || request.input('can_be_sold') === 'on'
    product.canBePurchased =
      request.input('can_be_purchased') === '1' || request.input('can_be_purchased') === 'on'
    product.useExpirationDate =
      request.input('use_expiration_date') === '1' || request.input('use_expiration_date') === 'on'
    product.shelfLifeDays = Math.max(0, Number(request.input('shelf_life_days')) || 0)
    product.alertDays = Math.max(0, Number(request.input('alert_days')) || 0)
    product.removalDays = Math.max(0, Number(request.input('removal_days')) || 0)
    product.uomId = Number(request.input('uom_id')) || null
    product.purchaseUomId = Number(request.input('purchase_uom_id')) || null
    product.brand = cleanOptStr(request.input('brand'))
    product.manufacturerPartNo = cleanOptStr(request.input('manufacturer_part_no'))
    product.gtin = cleanOptStr(request.input('gtin'))
    product.hsCode = cleanOptStr(request.input('hs_code'))
    product.countryOfOrigin = cleanOptStr(request.input('country_of_origin')) || 'Türkiye'
    product.taxRate = Math.min(100, Math.max(0, Number(request.input('tax_rate', 20)) || 0))
    product.costingMethod = cleanOptStr(request.input('costing_method')) || 'avco'
    product.weightKg = request.input('weight_kg') ? Number(request.input('weight_kg')) : null
    product.volumeM3 = request.input('volume_m3') ? Number(request.input('volume_m3')) : null
    product.leadTimeDays = Math.max(0, Number(request.input('lead_time_days')) || 0)
    product.minStockQty = Math.max(0, Number(request.input('min_stock_qty')) || 0)
    product.maxStockQty = Math.max(0, Number(request.input('max_stock_qty')) || 0)
    product.reorderQty = Math.max(0, Number(request.input('reorder_qty')) || 0)
    product.warrantyMonths = Math.max(0, Number(request.input('warranty_months', 24)) || 0)

    await product.save()

    await audit.log({
      module: 'product',
      action: 'Ürün Güncellendi',
      summary: `"${product.name}" ana verisi güncellendi.`,
      entityType: 'product',
      entityId: product.id,
    })

    session.flash('success', `"${product.name}" güncellendi.`)
    return response.redirect(`/product/${product.id}`)
  }

  /**
   * POST /product/:id/delete — Delete Product Master
   */
  async destroy({ params, response, session }: HttpContext) {
    const product = await ProductTemplate.find(Number(params.id))
    if (product) {
      const name = product.name
      await product.delete()
      await audit.log({
        module: 'product',
        action: 'Ürün Silindi',
        summary: `"${name}" katalogdan silindi.`,
        entityType: 'product',
        entityId: Number(params.id),
      })
      session.flash('success', `"${name}" silindi.`)
    }
    return response.redirect('/product')
  }

  /**
   * POST /product/:id/image — Upload Product Image (PNG/JPG/WEBP, max 5MB)
   */
  async uploadImage({ params, request, response, session }: HttpContext) {
    const product = await ProductTemplate.find(Number(params.id))
    if (!product) return response.redirect('/product')

    const file = request.file('product_image', {
      size: '5mb',
      extnames: ['jpg', 'jpeg', 'png', 'webp', 'gif'],
    })

    if (!file || !file.isValid) {
      session.flash(
        'error',
        file?.errors?.[0]?.message || 'Geçerli bir görsel seçin (JPG, PNG, WEBP — maks. 5 MB).'
      )
      return response.redirect(`/product/${product.id}`)
    }

    const uploadDir = app.publicPath('uploads/products')
    await fs.mkdir(uploadDir, { recursive: true })
    const fileName = `prod_${product.id}_${Date.now()}.${file.extname}`
    await file.move(uploadDir, { name: fileName, overwrite: true })

    product.imageUrl = `/uploads/products/${fileName}`
    await product.save()

    session.flash('success', 'Ürün görseli yüklendi.')
    return response.redirect(`/product/${product.id}`)
  }

  /**
   * POST /product/:id/image/delete — Remove Product Image
   */
  async removeImage({ params, response, session }: HttpContext) {
    const product = await ProductTemplate.find(Number(params.id))
    if (product && product.imageUrl) {
      try {
        const diskPath = app.publicPath(product.imageUrl.replace(/^\/+/, ''))
        if (diskPath.startsWith(app.publicPath('uploads/products'))) {
          await fs.unlink(diskPath).catch(() => {})
        }
      } catch {
        // Ignore missing file on disk
      }
      product.imageUrl = null
      await product.save()
      session.flash('info', 'Ürün görseli kaldırıldı.')
    }
    return response.redirect(`/product/${params.id}`)
  }

  /**
   * POST /product/:id/releases — Release Product to a Company (SAP Org Level / Dynamics 365)
   */
  async upsertRelease({ params, request, response, session }: HttpContext) {
    const productId = Number(params.id)
    const companyId = Number(request.input('company_id'))
    if (!companyId) {
      session.flash('error', 'Lütfen dağıtılacak şirketi seçin.')
      return response.redirect(`/product/${productId}`)
    }

    await productReleaseService.upsertRelease(productId, companyId, {
      companySku: String(request.input('company_sku', '')).trim() || null,
      salesPrice: request.input('sales_price') ? Number(request.input('sales_price')) : null,
      costPrice: request.input('cost_price') ? Number(request.input('cost_price')) : null,
      taxRate: request.input('tax_rate') ? Number(request.input('tax_rate')) : null,
      costingMethod: String(request.input('costing_method', '')).trim() || null,
      canBeSold: request.input('can_be_sold') === '1' || request.input('can_be_sold') === 'on',
      canBePurchased:
        request.input('can_be_purchased') === '1' || request.input('can_be_purchased') === 'on',
      isActive: true,
    })

    session.flash('success', 'Ürün şirket dağıtım kaydı güncellendi.')
    return response.redirect(`/product/${productId}`)
  }

  /**
   * POST /product/:id/releases/:releaseId/delete — Remove Company Release
   */
  async destroyRelease({ params, response, session }: HttpContext) {
    await productReleaseService.removeRelease(Number(params.id), Number(params.releaseId))
    session.flash('info', 'Şirket dağıtım kaydı kaldırıldı.')
    return response.redirect(`/product/${params.id}`)
  }

  /**
   * POST /product/:id/specs — Save Technical Attribute Specification Value
   */
  async storeSpec({ params, request, response, session }: HttpContext) {
    const productId = Number(params.id)
    const attributeId = Number(request.input('attribute_id'))
    const valueText = String(request.input('value_text', '')).trim()

    if (!attributeId || !valueText) {
      session.flash('error', 'Nitelik ve değer zorunludur.')
      return response.redirect(`/product/${productId}`)
    }

    const existing = await ProductAttributeEntry.query()
      .where('product_id', productId)
      .where('attribute_id', attributeId)
      .first()

    if (existing) {
      existing.valueText = valueText
      await existing.save()
    } else {
      await ProductAttributeEntry.create({ productId, attributeId, valueText })
    }

    session.flash('success', 'Teknik özellik kaydedildi.')
    return response.redirect(`/product/${productId}`)
  }

  /**
   * POST /product/:id/specs/:entryId/delete — Remove Technical Spec
   */
  async destroySpec({ params, response, session }: HttpContext) {
    const row = await ProductAttributeEntry.query()
      .where('id', Number(params.entryId))
      .where('product_id', Number(params.id))
      .first()
    if (row) {
      await row.delete()
      session.flash('info', 'Teknik özellik kaldırıldı.')
    }
    return response.redirect(`/product/${params.id}`)
  }

  /**
   * POST /product/:id/suppliers — Add SAP MM Supplier Info Record
   */
  async storeSupplierInfo({ params, request, response, session }: HttpContext) {
    const product = await ProductTemplate.find(Number(params.id))
    if (!product) return response.redirect('/product')

    const supplierId = Number(request.input('supplier_id')) || null
    let supplierName = String(request.input('supplier_name', '')).trim()
    if (supplierId && !supplierName) {
      const contact = await Contact.find(supplierId)
      if (contact) supplierName = contact.name
    }
    if (!supplierName) {
      session.flash('error', 'Tedarikçi seçin veya adını girin.')
      return response.redirect(`/product/${product.id}`)
    }

    const isPreferred =
      request.input('is_preferred') === '1' || request.input('is_preferred') === 'on'
    if (isPreferred) {
      await ProductSupplierInfo.query()
        .where('product_id', product.id)
        .update({ is_preferred: false })
    }

    await ProductSupplierInfo.create({
      productId: product.id,
      supplierId,
      supplierName,
      supplierProductCode: String(request.input('supplier_product_code', '')).trim() || null,
      minQty: Math.max(1, Number(request.input('min_qty')) || 1),
      price: Math.max(0, roundMoney(Number(request.input('price')) || 0)),
      currencyCode: String(request.input('currency_code', 'TRY')).trim().toUpperCase() || 'TRY',
      leadTimeDays: Math.max(0, Number(request.input('lead_time_days')) || 3),
      isPreferred,
    })

    session.flash('success', `"${supplierName}" tedarikçi kaydı eklendi.`)
    return response.redirect(`/product/${product.id}`)
  }

  /**
   * POST /product/:id/suppliers/:infoId/delete
   */
  async destroySupplierInfo({ params, response, session }: HttpContext) {
    const row = await ProductSupplierInfo.query()
      .where('id', Number(params.infoId))
      .where('product_id', Number(params.id))
      .first()
    if (row) {
      await row.delete()
      session.flash('info', 'Tedarikçi kaydı kaldırıldı.')
    }
    return response.redirect(`/product/${params.id}`)
  }

  /**
   * POST /product/:id/barcodes — Add GS1 Validated Multi-Barcode
   */
  async storeBarcode({ params, request, response, session }: HttpContext) {
    const productId = Number(params.id)
    const barcode = String(request.input('barcode', '')).trim()
    const barcodeType = String(request.input('barcode_type', 'EAN13')).trim().toUpperCase()
    const settings = await ProductSetting.getAllParameters()

    if (settings.enforce_gs1_checkdigit === '1') {
      const check = validateProductBarcode(barcode, barcodeType)
      if (!check.valid) {
        session.flash('error', check.reason || 'Geçersiz barkod formatı.')
        return response.redirect(`/product/${productId}`)
      }
    }

    const dup = await ProductBarcode.findBy('barcode', barcode)
    if (dup) {
      session.flash('error', `"${barcode}" barkodu sistemde zaten kayıtlı.`)
      return response.redirect(`/product/${productId}`)
    }

    await ProductBarcode.create({
      productId,
      barcode,
      barcodeType,
      uomLabel: String(request.input('uom_label', 'Adet')).trim() || 'Adet',
      packagingQty: Math.max(0.01, Number(request.input('packaging_qty')) || 1),
    })

    session.flash('success', `"${barcode}" barkodu eklendi.`)
    return response.redirect(`/product/${productId}`)
  }

  /**
   * POST /product/:id/barcodes/:barcodeId/delete
   */
  async destroyBarcode({ params, response, session }: HttpContext) {
    const row = await ProductBarcode.query()
      .where('id', Number(params.barcodeId))
      .where('product_id', Number(params.id))
      .first()
    if (row) {
      await row.delete()
      session.flash('info', 'Barkod kaldırıldı.')
    }
    return response.redirect(`/product/${params.id}`)
  }
}

import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import ProductTemplate from '../models/product_template.ts'
import ProductVariant from '../models/product_variant.ts'
import ProductCategory from '../models/product_category.ts'
import ProductAttribute from '../models/product_attribute.ts'
import ProductSupplierInfo from '../models/product_supplier_info.ts'
import ProductBarcode from '../models/product_barcode.ts'
import ProductRevision from '../models/product_revision.ts'
import ProductRelation from '../models/product_relation.ts'
import ProductChannel from '../models/product_channel.ts'
import ProductLifecycleLog from '../models/product_lifecycle_log.ts'
import Uom from '../models/uom.ts'
import Contact from '../../contacts/models/contact.ts'
import productGovernanceService from '../services/product_governance_service.ts'
import { ProductLifecycleEngine } from '../domain/product_lifecycle_engine.ts'
import { ProductDataQualityEngine } from '../domain/product_data_quality_engine.ts'
import stockService from '../../stock/services/stock_service.ts'
import productVariantService from '../services/product_variant_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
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
} from '../constants.ts'

export default class ProductController {
  /**
   * 🎨 Ürün Varyantları Listesi (Odoo / Dynamics 365 Modeli)
   */
  async variants({ view, request, response }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()

    let query = ProductVariant.query()
      .preload('product', (pq) => pq.preload('category'))
      .orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('combination_name', `%${searchQuery}%`)
          .orWhereILike('sku', `%${searchQuery}%`)
          .orWhereILike('barcode', `%${searchQuery}%`)
      })
    }

    if (request.input('export') === 'csv') {
      const rows = await query
      return sendCsvExport(
        response,
        'urun-varyantlari',
        [
          { header: 'ID', value: (v) => v.id },
          { header: 'Varyant', value: (v) => v.combinationName || '' },
          { header: 'Ana Ürün', value: (v) => (v.product ? v.product.name : '') },
          { header: 'SKU', value: (v) => v.sku || '' },
          { header: 'Barkod', value: (v) => v.barcode || '' },
          { header: 'Fiyat Farkı', value: (v) => Number(v.priceExtra || 0) },
          { header: 'Stok', value: (v) => Number(v.onHand || 0) },
          { header: 'Durum', value: (v) => (v.isActive !== false ? 'Aktif' : 'Pasif') },
        ],
        rows
      )
    }

    const paginated = await paginateQuery(query, parsePagination(request))

    return view.render('product::variants', {
      variants: paginated.data,
      pagination: paginated.meta,
      searchQuery,
    })
  }

  /**
   * 📋 Enterprise Ürün Kataloğu — Tablo, Galeri ve Yaşam Döngüsü Kanban Görünümleri
   */
  async index({ view, request, response }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()
    const roleFilter = request.input('role', 'all') // 'all' | 'sold' | 'purchased'
    const rawType = request.input('type', 'all')
    const typeFilter = isProductType(rawType) ? rawType : 'all'
    const rawLifecycle = request.input('lifecycle', 'all')
    const lifecycleFilter = isProductLifecycleStage(rawLifecycle) ? rawLifecycle : 'all'
    const categoryFilter = request.input('category', '')
    const rawView = String(request.input('view', 'table') || 'table')
    const viewMode = ['table', 'grid', 'board'].includes(rawView) ? rawView : 'table'

    let query = ProductTemplate.query().preload('category').preload('uom').orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('name', `%${searchQuery}%`)
          .orWhereILike('internal_ref', `%${searchQuery}%`)
          .orWhereILike('barcode', `%${searchQuery}%`)
          .orWhereILike('brand', `%${searchQuery}%`)
      })
    }

    if (roleFilter === 'sold') {
      query = query.where('can_be_sold', true)
    } else if (roleFilter === 'purchased') {
      query = query.where('can_be_purchased', true)
    }

    if (typeFilter !== 'all') {
      query = query.where('type', typeFilter)
    }

    if (lifecycleFilter !== 'all') {
      query = query.where('lifecycle_stage', lifecycleFilter)
    }

    if (categoryFilter && !Number.isNaN(Number(categoryFilter))) {
      query = query.where('category_id', Number(categoryFilter))
    }

    if (request.input('export') === 'csv') {
      const [allRows, stockMap] = await Promise.all([query, stockService.getStockOnHandMap()])
      return sendCsvExport(
        response,
        'urunler',
        [
          { header: 'ID', value: (p) => p.id },
          { header: 'Ürün Adı', value: (p) => p.name },
          { header: 'Marka', value: (p) => p.brand || '' },
          { header: 'SKU / İç Ref', value: (p) => p.internalRef || '' },
          { header: 'Barkod / GTIN', value: (p) => p.barcode || p.gtin || '' },
          { header: 'GTİP / HS Kodu', value: (p) => p.hsCode || '' },
          { header: 'Kategori', value: (p) => (p.category ? p.category.name : 'Kategorisiz') },
          { header: 'Birim', value: (p) => (p.uom ? p.uom.name : 'Adet') },
          { header: 'Tür', value: (p) => p.type || 'storable' },
          { header: 'Yaşam Döngüsü', value: (p) => p.lifecycleStage || 'active' },
          { header: 'Satış Fiyatı', value: (p) => Number(p.price) || 0 },
          { header: 'Maliyet', value: (p) => Number(p.cost) || 0 },
          { header: 'KDV (%)', value: (p) => Number(p.taxRate ?? 20) },
          { header: 'Marj (%)', value: (p) => p.marginPercent },
          {
            header: 'Mevcut Stok',
            value: (p) => (p.type === 'service' ? 'Hizmet' : stockMap.get(p.id) || 0),
          },
          { header: 'Durum', value: (p) => p.status },
        ],
        allRows
      )
    }

    const perPageDefault = viewMode === 'board' ? 60 : viewMode === 'grid' ? 24 : 20
    const [paginated, allForStats, stockMap, categories, uoms, barcodeRows, supplierRows] =
      await Promise.all([
        paginateQuery(query, parsePagination(request, perPageDefault)),
        ProductTemplate.query(),
        stockService.getStockOnHandMap(),
        ProductCategory.query().orderBy('name', 'asc'),
        Uom.query().orderBy('id', 'asc'),
        db.from('product_barcodes').select('product_id').count('* as total').groupBy('product_id'),
        db
          .from('product_supplier_infos')
          .select('product_id')
          .count('* as total')
          .groupBy('product_id'),
      ])

    const barcodeCountMap = new Map<number, number>()
    for (const r of barcodeRows) barcodeCountMap.set(Number(r.product_id), Number(r.total || 0))
    const supplierCountMap = new Map<number, number>()
    for (const r of supplierRows) supplierCountMap.set(Number(r.product_id), Number(r.total || 0))

    const catalogStats = {
      total: allForStats.length,
      storable: allForStats.filter((p) => p.type === 'storable').length,
      service: allForStats.filter((p) => p.type === 'service').length,
      lowStock: allForStats.filter(
        (p) =>
          p.type === 'storable' &&
          Number(p.minStockQty || 0) > 0 &&
          (stockMap.get(p.id) || 0) <= Number(p.minStockQty)
      ).length,
      inReview: allForStats.filter((p) => (p.lifecycleStage || 'active') === 'in_review').length,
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
        barcodesCount: barcodeCountMap.get(p.id) || 0,
        suppliersCount: supplierCountMap.get(p.id) || 0,
      })

      const typeDef =
        PRODUCT_TYPE_DEFINITIONS[(isProductType(p.type) ? p.type : 'storable') as ProductType] ||
        PRODUCT_TYPE_DEFINITIONS.storable

      return {
        id: p.id,
        name: p.name,
        brand: p.brand,
        category: p.category ? p.category.name : 'Kategorisiz',
        uomName: p.uom ? p.uom.name : 'Adet',
        price: Number(p.price) || 0,
        cost: Number(p.cost) || 0,
        taxRate: Number(p.taxRate ?? 20),
        marginPercent: p.marginPercent,
        internalRef: p.internalRef,
        barcode: p.barcode,
        hsCode: p.hsCode,
        stock: p.type === 'service' ? null : stockMap.get(p.id) || 0,
        minStockQty: Number(p.minStockQty || 0),
        status: p.status,
        lifecycleStage: p.lifecycleStage || 'active',
        lifecycleMeta: p.lifecycleMeta,
        canBeSold: Boolean(p.canBeSold),
        canBePurchased: Boolean(p.canBePurchased),
        type: p.type || 'storable',
        typeLabel: typeDef.label,
        typeIcon: typeDef.icon,
        qualityScore: quality.overallScore,
        qualityGrade: quality.grade,
        suppliersCount: supplierCountMap.get(p.id) || 0,
      }
    })

    const lifecycleColumns = Object.values(PRODUCT_LIFECYCLE_DEFINITIONS).map((stageDef) => {
      const items = products.filter((p) => p.lifecycleStage === stageDef.code)
      return {
        ...stageDef,
        items,
        count: items.length,
      }
    })

    return view.render('product::list', {
      products,
      catalogStats,
      pagination: paginated.meta,
      categories,
      uoms,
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
   * ➕ Yeni Ürün Formu
   */
  async create({ view }: HttpContext) {
    const [categories, attributes, uoms, suppliers] = await Promise.all([
      ProductCategory.query().orderBy('name', 'asc'),
      ProductAttribute.query().preload('values').orderBy('sequence', 'asc'),
      Uom.query().orderBy('id', 'asc'),
      Contact.query().where('is_supplier', true).orderBy('name', 'asc'),
    ])

    return view.render('product::form', {
      product: {
        canBeSold: true,
        canBePurchased: true,
        type: 'storable',
        status: 'active',
        lifecycleStage: 'active',
        costingMethod: 'avco',
        taxRate: 20,
        warrantyMonths: 24,
        countryOfOrigin: 'Türkiye',
        price: 0,
        cost: 0,
      },
      categories,
      attributes,
      uoms,
      suppliers,
      supplierInfos: [],
      barcodes: [],
      revisions: [],
      relations: [],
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
      stats: {
        onHand: 0,
        salesCount: 0,
        purchasesCount: 0,
        variantsCount: 0,
      },
      variants: [],
    })
  }

  /**
   * 💾 Yeni Ürün Kaydet + Otomatik Audit Log
   */
  async store({ request, response, session }: HttpContext) {
    const data = request.only([
      'name',
      'category_id',
      'price',
      'cost',
      'internal_ref',
      'barcode',
      'description',
      'status',
      'type',
      'initial_stock',
    ])

    const name = data.name ? data.name.trim() : ''
    if (!name) {
      session.flash('error', 'Ürün adı zorunludur.')
      return response.redirect().back()
    }

    const canBeSold =
      request.input('can_be_sold') === 'on' ||
      request.input('can_be_sold') === '1' ||
      request.input('can_be_sold') === true
    const canBePurchased =
      request.input('can_be_purchased') === 'on' ||
      request.input('can_be_purchased') === '1' ||
      request.input('can_be_purchased') === true
    const type: ProductType = isProductType(data.type) ? data.type : 'storable'
    const status: ProductStatus = isProductStatus(data.status) ? data.status : 'active'

    const rawTracking = request.input('tracking_type')
    const trackingType: ProductTrackingType = isProductTrackingType(rawTracking)
      ? rawTracking
      : 'none'
    const useExpirationDate =
      request.input('use_expiration_date') === '1' ||
      request.input('use_expiration_date') === 'on' ||
      request.input('use_expiration_date') === true
    const shelfLifeDays = Math.max(0, Number(request.input('shelf_life_days')) || 0)
    const alertDays = Math.max(0, Number(request.input('alert_days')) || 0)
    const removalDays = Math.max(0, Number(request.input('removal_days')) || 0)

    const categoryId =
      data.category_id && !Number.isNaN(Number(data.category_id)) ? Number(data.category_id) : null

    const product = await ProductTemplate.create({
      name,
      categoryId,
      price: Math.max(0, Number(data.price) || 0),
      cost: Math.max(0, Number(data.cost) || 0),
      internalRef: data.internal_ref ? data.internal_ref.trim() : null,
      barcode: data.barcode ? data.barcode.trim() : null,
      description: data.description ? data.description.trim() : null,
      status,
      canBeSold,
      canBePurchased,
      type,
      trackingType,
      useExpirationDate,
      shelfLifeDays,
      alertDays,
      removalDays,
      uomId: Number(request.input('uom_id')) || null,
      purchaseUomId: Number(request.input('purchase_uom_id')) || null,
      brand: String(request.input('brand', '')).trim() || null,
      manufacturerPartNo: String(request.input('manufacturer_part_no', '')).trim() || null,
      gtin: String(request.input('gtin', '')).trim() || null,
      hsCode: String(request.input('hs_code', '')).trim() || null,
      countryOfOrigin: String(request.input('country_of_origin', 'Türkiye')).trim() || 'Türkiye',
      taxRate: Math.min(100, Math.max(0, Number(request.input('tax_rate', 20)) || 0)),
      costingMethod: String(request.input('costing_method', 'avco')).trim() || 'avco',
      weightKg: request.input('weight_kg') ? Number(request.input('weight_kg')) : null,
      volumeM3: request.input('volume_m3') ? Number(request.input('volume_m3')) : null,
      leadTimeDays: Math.max(0, Number(request.input('lead_time_days')) || 0),
      minStockQty: Math.max(0, Number(request.input('min_stock_qty')) || 0),
      maxStockQty: Math.max(0, Number(request.input('max_stock_qty')) || 0),
      reorderQty: Math.max(0, Number(request.input('reorder_qty')) || 0),
      lifecycleStage: String(request.input('lifecycle_stage', 'active')).trim() || 'active',
      warrantyMonths: Math.max(0, Number(request.input('warranty_months', 24)) || 0),
    })

    // Başlangıç stoğu sadece stoklanabilir ürünler için geçerlidir
    const initialQty = Number(data.initial_stock)
    if (type === 'storable' && initialQty > 0) {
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

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'product',
      action: 'Ürün Eklendi',
      summary: `"${product.name}" kataloğa eklendi.`,
      details: `Tür: ${type === 'storable' ? 'Stoklu Ürün' : 'Hizmet'}, Satış Fiyatı: ₺${product.price.toLocaleString('tr-TR')}, Satılabilir: ${canBeSold ? 'Evet' : 'Hayır'}, Satın Alınabilir: ${canBePurchased ? 'Evet' : 'Hayır'}`,
      entityType: 'product',
      entityId: product.id,
    })

    session.flash('success', `"${product.name}" başarıyla ürün kataloğuna eklendi.`)
    return response.redirect('/product')
  }

  /**
   * 🔍 Ürün Detayı ve Düzenleme (Odoo Form & Smart Buttons)
   */
  async show({ view, params, response, session }: HttpContext) {
    const productId = Number(params.id)
    if (!productId || Number.isNaN(productId) || productId <= 0) {
      session.flash('error', 'Geçersiz ürün ID.')
      return response.redirect('/product')
    }

    const [
      product,
      categories,
      attributes,
      variants,
      uoms,
      suppliers,
      supplierInfos,
      barcodes,
      revisions,
      relations,
      channels,
      lifecycleLogs,
      allProducts,
      qualityReport,
      stockMap,
    ] = await Promise.all([
      ProductTemplate.query().where('id', productId).preload('category').preload('uom').first(),
      ProductCategory.query().orderBy('name', 'asc'),
      ProductAttribute.query().preload('values').orderBy('sequence', 'asc'),
      ProductVariant.query().where('productId', productId),
      Uom.query().orderBy('id', 'asc'),
      Contact.query().where('is_supplier', true).orderBy('name', 'asc'),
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
      ProductChannel.query().where('product_id', productId),
      ProductLifecycleLog.query().where('product_id', productId).orderBy('id', 'desc').limit(10),
      ProductTemplate.query()
        .whereNot('id', productId)
        .orderBy('name', 'asc')
        .select('id', 'name', 'internal_ref'),
      productGovernanceService.evaluateProductQuality(productId),
      stockService.getStockOnHandMap(),
    ])

    if (!product) {
      session.flash('error', 'Ürün bulunamadı.')
      return response.redirect('/product')
    }

    let salesCount = 0
    let purchasesCount = 0

    try {
      const [salesRes, purchRes] = await Promise.all([
        db.from('sales_order_lines').where('product_id', product.id).count('* as total'),
        db.from('purchase_order_lines').where('product_id', product.id).count('* as total'),
      ])
      salesCount = salesRes[0]?.total ? Number(salesRes[0].total) : 0
      purchasesCount = purchRes[0]?.total ? Number(purchRes[0].total) : 0
    } catch {
      // Tablolar henüz oluşmamışsa güvenli fallback
    }

    const formattedProduct = {
      id: product.id,
      name: product.name,
      categoryId: product.categoryId,
      category: product.category ? product.category.name : '',
      price: product.price,
      cost: product.cost,
      internalRef: product.internalRef,
      barcode: product.barcode,
      description: product.description,
      status: product.status,
      canBeSold: Boolean(product.canBeSold),
      canBePurchased: Boolean(product.canBePurchased),
      type: product.type || 'storable',
      trackingType: product.trackingType || 'none',
      useExpirationDate: Boolean(product.useExpirationDate),
      shelfLifeDays: product.shelfLifeDays || 0,
      alertDays: product.alertDays || 0,
      removalDays: product.removalDays || 0,
      uomId: product.uomId,
      purchaseUomId: product.purchaseUomId,
      brand: product.brand,
      manufacturerPartNo: product.manufacturerPartNo,
      gtin: product.gtin,
      hsCode: product.hsCode,
      countryOfOrigin: product.countryOfOrigin || 'Türkiye',
      taxRate: Number(product.taxRate ?? 20),
      costingMethod: product.costingMethod || 'avco',
      weightKg: product.weightKg,
      volumeM3: product.volumeM3,
      leadTimeDays: product.leadTimeDays || 0,
      minStockQty: Number(product.minStockQty || 0),
      maxStockQty: Number(product.maxStockQty || 0),
      reorderQty: Number(product.reorderQty || 0),
      lifecycleStage: product.lifecycleStage || 'active',
      warrantyMonths: product.warrantyMonths ?? 24,
    }

    const stats = {
      onHand: product.type === 'service' ? 0 : stockMap.get(product.id) || 0,
      salesCount,
      purchasesCount,
      variantsCount: variants.length,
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
      product: formattedProduct,
      categories,
      attributes,
      variants,
      uoms,
      suppliers,
      supplierInfos,
      barcodes,
      revisions,
      relations,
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
      stats,
    })
  }

  /**
   * ✏️ Ürün Güncelle + Otomatik Audit Log
   */
  async update({ request, params, response, session }: HttpContext) {
    const productId = Number(params.id)
    if (!productId || Number.isNaN(productId) || productId <= 0) {
      session.flash('error', 'Geçersiz ürün ID.')
      return response.redirect('/product')
    }

    const product = await ProductTemplate.find(productId)
    if (!product) {
      session.flash('error', 'Güncellenecek ürün bulunamadı.')
      return response.redirect('/product')
    }

    const data = request.only([
      'name',
      'category_id',
      'price',
      'cost',
      'internal_ref',
      'barcode',
      'description',
      'status',
      'type',
    ])

    const name = data.name ? data.name.trim() : ''
    if (!name) {
      session.flash('error', 'Ürün adı zorunludur.')
      return response.redirect().back()
    }

    const canBeSold =
      request.input('can_be_sold') === 'on' ||
      request.input('can_be_sold') === '1' ||
      request.input('can_be_sold') === true
    const canBePurchased =
      request.input('can_be_purchased') === 'on' ||
      request.input('can_be_purchased') === '1' ||
      request.input('can_be_purchased') === true
    const type: ProductType = isProductType(data.type) ? data.type : product.type
    const status: ProductStatus = isProductStatus(data.status) ? data.status : product.status

    const rawTracking = request.input('tracking_type')
    const trackingType: ProductTrackingType = isProductTrackingType(rawTracking)
      ? rawTracking
      : product.trackingType || 'none'
    const useExpirationDate =
      request.input('use_expiration_date') === '1' ||
      request.input('use_expiration_date') === 'on' ||
      request.input('use_expiration_date') === true
    const shelfLifeDays = Math.max(0, Number(request.input('shelf_life_days')) || 0)
    const alertDays = Math.max(0, Number(request.input('alert_days')) || 0)
    const removalDays = Math.max(0, Number(request.input('removal_days')) || 0)

    const oldName = product.name
    const oldPrice = product.price

    product.name = name
    product.categoryId =
      data.category_id && !Number.isNaN(Number(data.category_id)) ? Number(data.category_id) : null
    product.price = Math.max(0, Number(data.price) || 0)
    product.cost = Math.max(0, Number(data.cost) || 0)
    product.internalRef = data.internal_ref ? data.internal_ref.trim() : null
    product.barcode = data.barcode ? data.barcode.trim() : null
    product.description = data.description ? data.description.trim() : null
    product.status = status
    product.canBeSold = canBeSold
    product.canBePurchased = canBePurchased
    product.type = type
    product.trackingType = trackingType
    product.useExpirationDate = useExpirationDate
    product.shelfLifeDays = shelfLifeDays
    product.alertDays = alertDays
    product.removalDays = removalDays
    if (request.input('uom_id') !== undefined) {
      product.uomId = Number(request.input('uom_id')) || null
    }
    if (request.input('purchase_uom_id') !== undefined) {
      product.purchaseUomId = Number(request.input('purchase_uom_id')) || null
    }
    if (request.input('brand') !== undefined) {
      product.brand = String(request.input('brand', '')).trim() || null
    }
    if (request.input('manufacturer_part_no') !== undefined) {
      product.manufacturerPartNo = String(request.input('manufacturer_part_no', '')).trim() || null
    }
    if (request.input('gtin') !== undefined) {
      product.gtin = String(request.input('gtin', '')).trim() || null
    }
    if (request.input('hs_code') !== undefined) {
      product.hsCode = String(request.input('hs_code', '')).trim() || null
    }
    if (request.input('country_of_origin') !== undefined) {
      product.countryOfOrigin =
        String(request.input('country_of_origin', 'Türkiye')).trim() || 'Türkiye'
    }
    if (request.input('tax_rate') !== undefined) {
      product.taxRate = Math.min(100, Math.max(0, Number(request.input('tax_rate', 20)) || 0))
    }
    if (request.input('costing_method') !== undefined) {
      product.costingMethod = String(request.input('costing_method', 'avco')).trim() || 'avco'
    }
    if (request.input('weight_kg') !== undefined) {
      product.weightKg = request.input('weight_kg') ? Number(request.input('weight_kg')) : null
    }
    if (request.input('volume_m3') !== undefined) {
      product.volumeM3 = request.input('volume_m3') ? Number(request.input('volume_m3')) : null
    }
    if (request.input('lead_time_days') !== undefined) {
      product.leadTimeDays = Math.max(0, Number(request.input('lead_time_days')) || 0)
    }
    if (request.input('min_stock_qty') !== undefined) {
      product.minStockQty = Math.max(0, Number(request.input('min_stock_qty')) || 0)
    }
    if (request.input('max_stock_qty') !== undefined) {
      product.maxStockQty = Math.max(0, Number(request.input('max_stock_qty')) || 0)
    }
    if (request.input('reorder_qty') !== undefined) {
      product.reorderQty = Math.max(0, Number(request.input('reorder_qty')) || 0)
    }
    if (request.input('lifecycle_stage') !== undefined) {
      product.lifecycleStage = String(request.input('lifecycle_stage', 'active')).trim() || 'active'
    }
    if (request.input('warranty_months') !== undefined) {
      product.warrantyMonths = Math.max(0, Number(request.input('warranty_months', 24)) || 0)
    }

    await product.save()

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'product',
      action: 'Ürün Güncellendi',
      summary: `"${product.name}" kartı güncellendi.`,
      details: `${oldName !== product.name ? `İsim: "${oldName}" ➔ "${product.name}", ` : ''}Fiyat: ₺${oldPrice.toLocaleString('tr-TR')} ➔ ₺${product.price.toLocaleString('tr-TR')}, Satılabilir: ${canBeSold ? 'Evet' : 'Hayır'}, Satın Alınabilir: ${canBePurchased ? 'Evet' : 'Hayır'}`,
      entityType: 'product',
      entityId: product.id,
    })

    session.flash('success', `"${product.name}" başarıyla güncellendi.`)
    return response.redirect('/product')
  }

  /**
   * 🗑️ Ürün Sil + Otomatik Audit Log
   */
  async destroy({ params, response, session }: HttpContext) {
    const productId = Number(params.id)
    if (!productId || Number.isNaN(productId) || productId <= 0) {
      session.flash('error', 'Geçersiz ürün ID.')
      return response.redirect('/product')
    }

    const product = await ProductTemplate.find(productId)
    if (!product) {
      session.flash('error', 'Silinecek ürün bulunamadı.')
      return response.redirect('/product')
    }

    const name = product.name
    const id = product.id

    // 🛡️ Bütünlük Kalkanı: Bu ürüne bağlı sipariş, stok hareketi veya üretim kaydı var mı?
    let totalRelations = 0
    try {
      const [soLines, poLines, stockMoves, posLines, bomLines] = await Promise.all([
        db.from('sales_order_lines').where('product_id', id).count('* as total'),
        db.from('purchase_order_lines').where('product_id', id).count('* as total'),
        db.from('stock_moves').where('product_id', id).count('* as total'),
        db.from('pos_order_lines').where('product_id', id).count('* as total'),
        db.from('bom_lines').where('product_id', id).count('* as total'),
      ])

      totalRelations =
        Number(soLines[0]?.total ?? 0) +
        Number(poLines[0]?.total ?? 0) +
        Number(stockMoves[0]?.total ?? 0) +
        Number(posLines[0]?.total ?? 0) +
        Number(bomLines[0]?.total ?? 0)
    } catch {
      // Tablolardan bazıları henüz migrate edilmemişse
    }

    if (totalRelations > 0) {
      session.flash(
        'error',
        `"${name}" ürününe bağlı satış/satın alma siparişleri, reçeteler veya stok hareketleri bulunduğu için silinemez. Dilerseniz ürün durumunu "Arşivlendi" yapabilirsiniz.`
      )
      return response.redirect('/product')
    }

    await product.delete()

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'product',
      action: 'Ürün Silindi',
      summary: `"${name}" ürün kataloğundan silindi.`,
      entityType: 'product',
      entityId: id,
    })

    session.flash('success', `"${name}" başarıyla silindi.`)
    return response.redirect('/product')
  }

  /**
   * ⚡ Odoo Standart Varyant Türetici (Seçilen Nitelik Değerlerinden Kartezyen Çarpım İle Varyant Oluşturma)
   */
  async generateVariants({ params, request, response, session }: HttpContext) {
    const productId = Number(params.id)
    if (!productId || Number.isNaN(productId) || productId <= 0) {
      session.flash('error', 'Geçersiz ürün ID.')
      return response.redirect('/product')
    }

    const product = await ProductTemplate.find(productId)
    if (!product) {
      session.flash('error', 'Ürün bulunamadı.')
      return response.redirect('/product')
    }

    const allInputs = request.all()
    const attributeGroups: string[][] = []

    for (const key of Object.keys(allInputs)) {
      if (key.startsWith('attr_') && Array.isArray(allInputs[key]) && allInputs[key].length > 0) {
        attributeGroups.push(allInputs[key].filter(Boolean))
      }
    }

    if (attributeGroups.length === 0) {
      session.flash('error', 'Lütfen varyant türetmek için en az bir nitelik ve değer seçin.')
      return response.redirect(`/product/${product.id}`)
    }

    const createdCount = await productVariantService.generateFromAttributes(
      product,
      attributeGroups
    )

    session.flash(
      'success',
      `${createdCount} adet yeni varyant kombinasyonu başarıyla oluşturuldu.`
    )
    return response.redirect(`/product/${product.id}`)
  }

  /**
   * ➕ Manuel Tekil Varyant Ekle
   */
  async addVariant({ params, request, response, session }: HttpContext) {
    const productId = Number(params.id)
    if (!productId || Number.isNaN(productId) || productId <= 0) {
      session.flash('error', 'Geçersiz ürün ID.')
      return response.redirect('/product')
    }

    const product = await ProductTemplate.find(productId)
    if (!product) {
      session.flash('error', 'Ürün bulunamadı.')
      return response.redirect('/product')
    }

    try {
      const variant = await productVariantService.addVariant(product, {
        combinationName: request.input('combination_name') || '',
        sku: request.input('sku'),
        barcode: request.input('barcode'),
        priceExtra: Number(request.input('price_extra')) || 0,
        costExtra: Number(request.input('cost_extra')) || 0,
        onHand: Math.max(0, Number(request.input('on_hand')) || 0),
      })

      session.flash('success', `"${variant.combinationName}" varyantı başarıyla eklendi.`)
      return response.redirect(`/product/${product.id}`)
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'Varyant eklenemedi.')
      return response.redirect(`/product/${product.id}`)
    }
  }

  /**
   * ✏️ Varyant Güncelle (SKU, Barkod, Ek Fiyat, Durum)
   */
  async updateVariant({ params, request, response, session }: HttpContext) {
    const variantId = Number(params.id)
    const isJson = Boolean(request.ajax() || request.header('accept')?.includes('json'))

    if (!variantId || Number.isNaN(variantId) || variantId <= 0) {
      if (isJson) return response.status(400).json({ error: 'Geçersiz varyant ID.' })
      session.flash('error', 'Geçersiz varyant ID.')
      return response.redirect().back()
    }

    const variant = await ProductVariant.find(variantId)
    if (!variant) {
      if (isJson) return response.status(404).json({ error: 'Varyant bulunamadı.' })
      session.flash('error', 'Varyant bulunamadı.')
      return response.redirect().back()
    }

    const updated = await productVariantService.updateVariant(variant, {
      sku: request.input('sku') !== undefined ? request.input('sku') || null : undefined,
      barcode:
        request.input('barcode') !== undefined ? request.input('barcode') || null : undefined,
      priceExtra:
        request.input('price_extra') !== undefined
          ? Number(request.input('price_extra')) || 0
          : undefined,
      costExtra:
        request.input('cost_extra') !== undefined
          ? Number(request.input('cost_extra')) || 0
          : undefined,
      onHand:
        request.input('on_hand') !== undefined
          ? Math.max(0, Number(request.input('on_hand')) || 0)
          : undefined,
      isActive:
        request.input('is_active') !== undefined
          ? request.input('is_active') === '1' ||
            request.input('is_active') === true ||
            request.input('is_active') === 'true'
          : undefined,
    })

    if (isJson) {
      return response.json({ success: true, variant: updated })
    }

    session.flash('success', `"${updated.combinationName}" varyantı güncellendi.`)
    return response.redirect().back()
  }

  /**
   * 🗑️ Varyant Sil
   */
  async destroyVariant({ params, response, session }: HttpContext) {
    const variantId = Number(params.id)
    if (!variantId || Number.isNaN(variantId) || variantId <= 0) {
      session.flash('error', 'Geçersiz varyant ID.')
      return response.redirect().back()
    }

    const variant = await ProductVariant.find(variantId)
    if (!variant) {
      session.flash('error', 'Varyant bulunamadı.')
      return response.redirect().back()
    }

    const name = await productVariantService.destroyVariant(variant)
    session.flash('success', `"${name}" varyantı başarıyla silindi.`)
    return response.redirect().back()
  }
}

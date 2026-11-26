import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import ProductTemplate from '../models/product_template.ts'
import ProductVariant from '../models/product_variant.ts'
import ProductCategory from '../models/product_category.ts'
import ProductAttribute from '../models/product_attribute.ts'
import stockService from '../../stock/services/stock_service.ts'
import productVariantService from '../services/product_variant_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'
import {
  type ProductType,
  type ProductStatus,
  type ProductTrackingType,
  isProductType,
  isProductStatus,
  isProductTrackingType,
} from '../constants.ts'

export default class ProductController {
  /**
   * 🎨 Ürün Varyantları Listesi (Odoo Modeli)
   */
  async variants({ view, request }: HttpContext) {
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

    const paginated = await paginateQuery(query, parsePagination(request))

    return view.render('product::variants', {
      variants: paginated.data,
      pagination: paginated.meta,
      searchQuery,
    })
  }

  /**
   * 📋 Ürün Listesi & Odoo Tarzı Akıllı Filtreler
   */
  async index({ view, request, response }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()
    const roleFilter = request.input('role', 'all') // 'all' | 'sold' | 'purchased'
    const rawType = request.input('type', 'all')
    const typeFilter = isProductType(rawType) ? rawType : rawType === 'all' ? 'all' : 'all'
    const categoryFilter = request.input('category', '')

    let query = ProductTemplate.query().preload('category').orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('name', `%${searchQuery}%`)
          .orWhereILike('internal_ref', `%${searchQuery}%`)
          .orWhereILike('barcode', `%${searchQuery}%`)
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
          { header: 'SKU / İç Ref', value: (p) => p.internalRef || '' },
          { header: 'Barkod', value: (p) => p.barcode || '' },
          { header: 'Kategori', value: (p) => (p.category ? p.category.name : 'Kategorisiz') },
          { header: 'Tür', value: (p) => p.type || 'storable' },
          { header: 'Satış Fiyatı', value: (p) => Number(p.price) || 0 },
          { header: 'Maliyet', value: (p) => Number(p.cost) || 0 },
          {
            header: 'Mevcut Stok',
            value: (p) => (p.type === 'service' ? 'Hizmet' : stockMap.get(p.id) || 0),
          },
          { header: 'Durum', value: (p) => p.status },
        ],
        allRows
      )
    }

    const [paginated, stockMap, categories] = await Promise.all([
      paginateQuery(query, parsePagination(request)),
      stockService.getStockOnHandMap(),
      ProductCategory.query().orderBy('name', 'asc'),
    ])

    const products = paginated.data.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category ? p.category.name : 'Kategorisiz',
      price: Number(p.price) || 0,
      cost: Number(p.cost) || 0,
      internalRef: p.internalRef,
      barcode: p.barcode,
      stock: p.type === 'service' ? null : stockMap.get(p.id) || 0,
      status: p.status,
      canBeSold: Boolean(p.canBeSold),
      canBePurchased: Boolean(p.canBePurchased),
      type: p.type || 'storable',
    }))

    return view.render('product::list', {
      products,
      pagination: paginated.meta,
      categories,
      searchQuery,
      roleFilter,
      typeFilter,
      categoryFilter,
    })
  }

  /**
   * ➕ Yeni Ürün Formu
   */
  async create({ view }: HttpContext) {
    const [categories, attributes] = await Promise.all([
      ProductCategory.query().orderBy('name', 'asc'),
      ProductAttribute.query().preload('values').orderBy('sequence', 'asc'),
    ])

    return view.render('product::form', {
      product: {
        canBeSold: true,
        canBePurchased: true,
        type: 'storable',
        status: 'active',
        price: 0,
        cost: 0,
      },
      categories,
      attributes,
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

    const [product, categories, attributes, variants, stockMap] = await Promise.all([
      ProductTemplate.query().where('id', productId).preload('category').first(),
      ProductCategory.query().orderBy('name', 'asc'),
      ProductAttribute.query().preload('values').orderBy('sequence', 'asc'),
      ProductVariant.query().where('productId', productId),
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
    }

    const stats = {
      onHand: product.type === 'service' ? 0 : stockMap.get(product.id) || 0,
      salesCount,
      purchasesCount,
      variantsCount: variants.length,
    }

    return view.render('product::form', {
      product: formattedProduct,
      categories,
      attributes,
      variants,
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

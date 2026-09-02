import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import ProductTemplate from '../models/product_template.ts'
import ProductVariant from '../models/product_variant.ts'
import ProductCategory from '../models/product_category.ts'
import ProductAttribute from '../models/product_attribute.ts'
import stockService from '../../stock/services/stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import {
  type ProductType,
  type ProductStatus,
  isProductType,
  isProductStatus,
} from '../constants.ts'

export default class ProductController {
  /**
   * 🎨 Ürün Varyantları Listesi (Odoo Modeli)
   */
  async variants({ view, request }: HttpContext) {
    const searchQuery = request.input('q', '').trim()

    let query = ProductVariant.query().preload('product', (pq) => pq.preload('category')).orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('combination_name', `%${searchQuery}%`)
          .orWhereILike('sku', `%${searchQuery}%`)
          .orWhereILike('barcode', `%${searchQuery}%`)
      })
    }

    const variants = await query

    return view.render('product::variants', {
      variants,
      searchQuery,
    })
  }

  /**
   * 📋 Ürün Listesi & Odoo Tarzı Akıllı Filtreler
   */
  async index({ view, request }: HttpContext) {
    const searchQuery = request.input('q', '').trim()
    const roleFilter = request.input('role', 'all') // 'all' | 'sold' | 'purchased'
    const typeFilter = request.input('type', 'all') // 'all' | 'storable' | 'service'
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

    if (typeFilter && typeFilter !== 'all') {
      query = query.where('type', typeFilter)
    }

    if (categoryFilter) {
      query = query.where('category_id', Number(categoryFilter))
    }

    const [rawProducts, stockMap, categories] = await Promise.all([
      query,
      stockService.getStockOnHandMap(),
      ProductCategory.query().orderBy('name', 'asc'),
    ])

    const products = rawProducts.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category ? p.category.name : 'Kategorisiz',
      price: Number(p.price) || 0,
      cost: Number(p.cost) || 0,
      internalRef: p.internalRef,
      barcode: p.barcode,
      stock: p.type === 'service' ? null : (stockMap.get(p.id) || 0),
      status: p.status,
      canBeSold: Boolean(p.canBeSold),
      canBePurchased: Boolean(p.canBePurchased),
      type: p.type || 'storable',
    }))

    return view.render('product::list', {
      products,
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

    const canBeSold = request.input('can_be_sold') === 'on' || request.input('can_be_sold') === '1' || request.input('can_be_sold') === true
    const canBePurchased = request.input('can_be_purchased') === 'on' || request.input('can_be_purchased') === '1' || request.input('can_be_purchased') === true
    const type: ProductType = isProductType(data.type) ? data.type : 'storable'
    const status: ProductStatus = isProductStatus(data.status) ? data.status : 'active'

    const trackingType = request.input('tracking_type', 'none')
    const useExpirationDate = request.input('use_expiration_date') === '1' || request.input('use_expiration_date') === 'on' || request.input('use_expiration_date') === true
    const shelfLifeDays = Number(request.input('shelf_life_days')) || 0
    const alertDays = Number(request.input('alert_days')) || 0
    const removalDays = Number(request.input('removal_days')) || 0

    const product = await ProductTemplate.create({
      name,
      categoryId: data.category_id ? Number(data.category_id) : null,
      price: Number(data.price) || 0,
      cost: Number(data.cost) || 0,
      internalRef: data.internal_ref ? data.internal_ref.trim() : null,
      barcode: data.barcode ? data.barcode.trim() : null,
      description: data.description ? data.description.trim() : null,
      status,
      canBeSold,
      canBePurchased,
      type,
      trackingType: ['none', 'lot', 'serial'].includes(trackingType) ? trackingType : 'none',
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
    const [product, categories, attributes, variants, stockMap] = await Promise.all([
      ProductTemplate.query().where('id', params.id).preload('category').first(),
      ProductCategory.query().orderBy('name', 'asc'),
      ProductAttribute.query().preload('values').orderBy('sequence', 'asc'),
      ProductVariant.query().where('productId', params.id),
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
      // Ignored if tables do not exist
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
      onHand: product.type === 'service' ? 0 : (stockMap.get(product.id) || 0),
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
    const product = await ProductTemplate.find(params.id)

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

    const canBeSold = request.input('can_be_sold') === 'on' || request.input('can_be_sold') === '1' || request.input('can_be_sold') === true
    const canBePurchased = request.input('can_be_purchased') === 'on' || request.input('can_be_purchased') === '1' || request.input('can_be_purchased') === true
    const type: ProductType = isProductType(data.type) ? data.type : product.type
    const status: ProductStatus = isProductStatus(data.status) ? data.status : product.status

    const trackingType = request.input('tracking_type', product.trackingType || 'none')
    const useExpirationDate = request.input('use_expiration_date') === '1' || request.input('use_expiration_date') === 'on' || request.input('use_expiration_date') === true
    const shelfLifeDays = Number(request.input('shelf_life_days')) || 0
    const alertDays = Number(request.input('alert_days')) || 0
    const removalDays = Number(request.input('removal_days')) || 0

    const oldName = product.name
    const oldPrice = product.price

    product.name = name
    product.categoryId = data.category_id ? Number(data.category_id) : null
    product.price = Number(data.price) || 0
    product.cost = Number(data.cost) || 0
    product.internalRef = data.internal_ref ? data.internal_ref.trim() : null
    product.barcode = data.barcode ? data.barcode.trim() : null
    product.description = data.description ? data.description.trim() : null
    product.status = status
    product.canBeSold = canBeSold
    product.canBePurchased = canBePurchased
    product.type = type
    product.trackingType = ['none', 'lot', 'serial'].includes(trackingType) ? trackingType : 'none'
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
    const product = await ProductTemplate.find(params.id)

    if (!product) {
      session.flash('error', 'Silinecek ürün bulunamadı.')
      return response.redirect('/product')
    }

    const name = product.name
    const id = product.id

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
}

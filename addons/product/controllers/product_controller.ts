import type { HttpContext } from '@adonisjs/core/http'
import ProductTemplate from '../models/product_template.ts'
import ProductCategory from '../models/product_category.ts'
import stockService from '../../stock/services/stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class ProductController {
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
    const categories = await ProductCategory.query().orderBy('name', 'asc')
    return view.render('product::form', {
      product: {
        canBeSold: true,
        canBePurchased: true,
        type: 'storable',
        status: 'active',
      },
      categories,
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
    const type = data.type === 'service' ? 'service' : 'storable'

    const product = await ProductTemplate.create({
      name,
      categoryId: data.category_id ? Number(data.category_id) : null,
      price: Number(data.price) || 0,
      cost: Number(data.cost) || 0,
      internalRef: data.internal_ref ? data.internal_ref.trim() : null,
      barcode: data.barcode ? data.barcode.trim() : null,
      description: data.description ? data.description.trim() : null,
      status: (data.status as any) || 'active',
      canBeSold,
      canBePurchased,
      type,
    })

    // Başlangıç stoğu sadece stoklanabilir ürünler için geçerlidir
    const initialQty = Number(data.initial_stock)
    if (type === 'storable' && initialQty > 0) {
      await stockService.recordMove({
        reference: `INIT-${product.id}`,
        productId: product.id,
        productName: product.name,
        sourceLocationId: 2,
        destinationLocationId: 1,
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
   * 🔍 Ürün Detayı ve Düzenleme
   */
  async show({ view, params, response, session }: HttpContext) {
    const [product, categories] = await Promise.all([
      ProductTemplate.query().where('id', params.id).preload('category').first(),
      ProductCategory.query().orderBy('name', 'asc'),
    ])

    if (!product) {
      session.flash('error', 'Ürün bulunamadı.')
      return response.redirect('/product')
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

    return view.render('product::form', {
      product: formattedProduct,
      categories,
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
    const type = data.type === 'service' ? 'service' : 'storable'

    const oldPrice = product.price
    const newPrice = Number(data.price) || 0

    product.merge({
      name,
      categoryId: data.category_id ? Number(data.category_id) : null,
      price: newPrice,
      cost: Number(data.cost) || 0,
      internalRef: data.internal_ref ? data.internal_ref.trim() : null,
      barcode: data.barcode ? data.barcode.trim() : null,
      description: data.description ? data.description.trim() : null,
      status: (data.status as any) || 'active',
      canBeSold,
      canBePurchased,
      type,
    })

    await product.save()

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'product',
      action: 'Ürün Güncellendi',
      summary: `"${product.name}" ürün bilgileri güncellendi.`,
      details: `Tür: ${type}, Fiyat: ₺${oldPrice} ➔ ₺${newPrice}, Satılabilir: ${canBeSold ? 'Evet' : 'Hayır'}, Satın Alınabilir: ${canBePurchased ? 'Evet' : 'Hayır'}`,
      entityType: 'product',
      entityId: product.id,
    })

    session.flash('success', `"${product.name}" bilgileri güncellendi.`)
    return response.redirect('/product')
  }

  /**
   * 🗑️ Ürün Sil + Otomatik Audit Log
   */
  async destroy({ params, response, session }: HttpContext) {
    const product = await ProductTemplate.find(params.id)

    if (product) {
      const name = product.name
      await product.delete()

      // 📜 Çekirdek Loglama
      await audit.log({
        module: 'product',
        action: 'Ürün Silindi',
        summary: `"${name}" ürünü katalogdan silindi.`,
        entityType: 'product',
        entityId: Number(params.id),
      })

      session.flash('success', `"${name}" katalogdan silindi.`)
    } else {
      session.flash('error', 'Silinecek ürün bulunamadı.')
    }

    return response.redirect('/product')
  }
}

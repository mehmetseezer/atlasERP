import type { HttpContext } from '@adonisjs/core/http'
import ProductTemplate from '../models/product_template.ts'
import ProductCategory from '../models/product_category.ts'
import stockService from '../../stock/services/stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class ProductController {
  /**
   * 📋 Ürün Listesi
   */
  async index({ view, request }: HttpContext) {
    // 1. Parametreler & Filtreler
    const searchQuery = request.input('q', '').trim()

    // 2. Sorgu Oluşturma
    let query = ProductTemplate.query().preload('category').orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('name', `%${searchQuery}%`)
          .orWhereILike('internal_ref', `%${searchQuery}%`)
          .orWhereILike('barcode', `%${searchQuery}%`)
      })
    }

    // 3. Veri Çekme & Servis Çağrısı (Paralel)
    const [rawProducts, stockMap] = await Promise.all([
      query,
      stockService.getStockOnHandMap(),
    ])

    // 4. Görünüm İçin Eşleme & Formatlama
    const products = rawProducts.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category ? p.category.name : 'Kategorisiz',
      price: Number(p.price) || 0,
      cost: Number(p.cost) || 0,
      internalRef: p.internalRef,
      barcode: p.barcode,
      stock: stockMap.get(p.id) || 0,
      status: p.status,
    }))

    return view.render('product::list', { products, searchQuery })
  }

  /**
   * ➕ Yeni Ürün Formu
   */
  async create({ view }: HttpContext) {
    const categories = await ProductCategory.query().orderBy('name', 'asc')
    return view.render('product::form', { product: null, categories })
  }

  /**
   * 💾 Yeni Ürün Kaydet + Otomatik Audit Log
   */
  async store({ request, response, session }: HttpContext) {
    // 1. Input Alma & Doğrulama
    const data = request.only([
      'name',
      'category_id',
      'price',
      'cost',
      'internal_ref',
      'barcode',
      'description',
      'status',
      'initial_stock',
    ])

    const name = data.name ? data.name.trim() : ''
    if (!name) {
      session.flash('error', 'Ürün adı zorunludur.')
      return response.redirect().back()
    }

    // 2. Ürün Kaydı Oluşturma
    const product = await ProductTemplate.create({
      name,
      categoryId: data.category_id ? Number(data.category_id) : null,
      price: Number(data.price) || 0,
      cost: Number(data.cost) || 0,
      internalRef: data.internal_ref ? data.internal_ref.trim() : null,
      barcode: data.barcode ? data.barcode.trim() : null,
      description: data.description ? data.description.trim() : null,
      status: (data.status as any) || 'active',
    })

    // 3. Başlangıç Stoğu Varsa Stok Hareketi Tetikleme
    const initialQty = Number(data.initial_stock)
    if (initialQty > 0) {
      await stockService.recordMove({
        reference: `INIT-${product.id}`,
        productId: product.id,
        productName: product.name,
        sourceLocationId: 2, // Harici tedarikçi / Sayım
        destinationLocationId: 1, // Ana Depo
        quantity: initialQty,
        status: 'done',
      })
    }

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'product',
      action: 'Ürün Eklendi',
      summary: `"${product.name}" kataloğa eklendi.`,
      details: `Satış Fiyatı: ₺${product.price.toLocaleString('tr-TR')}, Maliyet: ₺${product.cost.toLocaleString('tr-TR')}, Başlangıç Stoğu: ${initialQty || 0} adet`,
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
    ])

    const name = data.name ? data.name.trim() : ''
    if (!name) {
      session.flash('error', 'Ürün adı zorunludur.')
      return response.redirect().back()
    }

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
    })

    await product.save()

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'product',
      action: 'Ürün Güncellendi',
      summary: `"${product.name}" ürün bilgileri güncellendi.`,
      details: oldPrice !== newPrice ? `Fiyat Değişikliği: ₺${oldPrice} ➔ ₺${newPrice}` : `Durum: ${product.status}`,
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

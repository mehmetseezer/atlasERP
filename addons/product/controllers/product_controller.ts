import type { HttpContext } from '@adonisjs/core/http'
import ProductTemplate from '../models/product_template.ts'
import ProductCategory from '../models/product_category.ts'
import StockMove from '../../stock/models/stock_move.ts'

export default class ProductController {
  /**
   * Ürün listesi
   */
  async index({ view, request }: HttpContext) {
    const q = request.input('q', '').trim()

    let query = ProductTemplate.query().preload('category').orderBy('id', 'desc')

    if (q) {
      query = query.where((builder) => {
        builder
          .whereILike('name', `%${q}%`)
          .orWhereILike('internal_ref', `%${q}%`)
          .orWhereILike('barcode', `%${q}%`)
      })
    }

    const rawProducts = await query

    // Calculate stock for each product from StockMoves (incoming - outgoing)
    const stockMoves = await StockMove.query().where('status', 'done')
    const stockMap = new Map<number, number>()

    for (const move of stockMoves) {
      const current = stockMap.get(move.productId) || 0
      // Location 1 = Main Warehouse, Location 2 = Customer / Output
      if (move.destinationLocationId === 1) {
        stockMap.set(move.productId, current + move.quantity)
      } else if (move.sourceLocationId === 1) {
        stockMap.set(move.productId, current - move.quantity)
      }
    }

    const products = rawProducts.map((p) => {
      const calculatedStock = stockMap.get(p.id)
      return {
        id: p.id,
        name: p.name,
        category: p.category ? p.category.name : 'Genel',
        categoryId: p.categoryId,
        price: p.price,
        cost: p.cost,
        stock: calculatedStock !== undefined ? calculatedStock : 0,
        status: p.status,
        internalRef: p.internalRef,
        barcode: p.barcode,
      }
    })

    return view.render('product::list', { products, searchQuery: q })
  }

  /**
   * Yeni ürün formu
   */
  async create({ view }: HttpContext) {
    const categories = await ProductCategory.query().orderBy('name', 'asc')
    return view.render('product::form', { product: null, categories })
  }

  /**
   * Yeni ürün kaydet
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
      'initial_stock',
    ])

    if (!data.name || data.name.trim() === '') {
      session.flash('error', 'Ürün adı zorunludur.')
      return response.redirect().back()
    }

    const product = await ProductTemplate.create({
      name: data.name.trim(),
      categoryId: data.category_id ? Number(data.category_id) : null,
      price: Number(data.price) || 0,
      cost: Number(data.cost) || 0,
      internalRef: data.internal_ref ? data.internal_ref.trim() : null,
      barcode: data.barcode ? data.barcode.trim() : null,
      description: data.description ? data.description.trim() : null,
      status: (data.status as any) || 'active',
    })

    // If initial stock was provided, create an incoming stock move into Main Warehouse
    const initialQty = Number(data.initial_stock)
    if (initialQty > 0) {
      await StockMove.create({
        reference: `INIT-${product.id}`,
        productId: product.id,
        productName: product.name,
        sourceLocationId: 2, // External supplier / adjustment
        destinationLocationId: 1, // Main Warehouse
        quantity: initialQty,
        status: 'done',
      })
    }

    session.flash('success', `${product.name} başarıyla ürün kataloğuna eklendi.`)
    return response.redirect('/product')
  }

  /**
   * Ürün detayı ve düzenleme
   */
  async show({ view, params, response, session }: HttpContext) {
    const product = await ProductTemplate.query().where('id', params.id).preload('category').first()

    if (!product) {
      session.flash('error', 'Ürün bulunamadı.')
      return response.redirect('/product')
    }

    const categories = await ProductCategory.query().orderBy('name', 'asc')

    return view.render('product::form', {
      product: {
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
      },
      categories,
    })
  }

  /**
   * Ürün güncelle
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

    if (!data.name || data.name.trim() === '') {
      session.flash('error', 'Ürün adı zorunludur.')
      return response.redirect().back()
    }

    product.merge({
      name: data.name.trim(),
      categoryId: data.category_id ? Number(data.category_id) : null,
      price: Number(data.price) || 0,
      cost: Number(data.cost) || 0,
      internalRef: data.internal_ref ? data.internal_ref.trim() : null,
      barcode: data.barcode ? data.barcode.trim() : null,
      description: data.description ? data.description.trim() : null,
      status: (data.status as any) || 'active',
    })

    await product.save()

    session.flash('success', `${product.name} bilgileri güncellendi.`)
    return response.redirect('/product')
  }

  /**
   * Ürün sil
   */
  async destroy({ params, response, session }: HttpContext) {
    const product = await ProductTemplate.find(params.id)

    if (product) {
      const name = product.name
      await product.delete()
      session.flash('success', `${name} katalogdan silindi.`)
    } else {
      session.flash('error', 'Silinecek ürün bulunamadı.')
    }

    return response.redirect('/product')
  }
}

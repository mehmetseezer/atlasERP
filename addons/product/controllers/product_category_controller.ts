import type { HttpContext } from '@adonisjs/core/http'
import ProductCategory from '../models/product_category.ts'

export default class ProductCategoryController {
  /**
   * Kategori listesi
   */
  async index({ view, request }: HttpContext) {
    const q = request.input('q', '').trim()

    let query = ProductCategory.query().withCount('products').orderBy('sequence', 'asc').orderBy('name', 'asc')

    if (q) {
      query = query.whereILike('name', `%${q}%`)
    }

    const rawCategories = await query

    const categories = rawCategories.map((c) => ({
      id: c.id,
      name: c.name,
      sequence: c.sequence,
      productCount: Number(c.$extras.products_count || 0),
    }))

    return view.render('product::categories_list', { categories, searchQuery: q })
  }

  /**
   * Yeni kategori formu
   */
  async create({ view }: HttpContext) {
    return view.render('product::categories_form', { category: null })
  }

  /**
   * Yeni kategori kaydet
   */
  async store({ request, response, session }: HttpContext) {
    const name = request.input('name', '').trim()
    const sequence = Number(request.input('sequence')) || 10

    if (!name) {
      session.flash('error', 'Kategori adı zorunludur.')
      return response.redirect().back()
    }

    const category = await ProductCategory.create({
      name,
      sequence,
    })

    session.flash('success', `${category.name} kategorisi oluşturuldu.`)
    return response.redirect('/product/categories')
  }

  /**
   * Kategori düzenleme formu
   */
  async show({ view, params, response, session }: HttpContext) {
    const category = await ProductCategory.query().where('id', params.id).withCount('products').first()

    if (!category) {
      session.flash('error', 'Kategori bulunamadı.')
      return response.redirect('/product/categories')
    }

    return view.render('product::categories_form', {
      category: {
        id: category.id,
        name: category.name,
        sequence: category.sequence,
        productCount: Number(category.$extras.products_count || 0),
      },
    })
  }

  /**
   * Kategori güncelle
   */
  async update({ request, params, response, session }: HttpContext) {
    const category = await ProductCategory.find(params.id)

    if (!category) {
      session.flash('error', 'Güncellenecek kategori bulunamadı.')
      return response.redirect('/product/categories')
    }

    const name = request.input('name', '').trim()
    const sequence = Number(request.input('sequence')) || 10

    if (!name) {
      session.flash('error', 'Kategori adı boş olamaz.')
      return response.redirect().back()
    }

    category.name = name
    category.sequence = sequence
    await category.save()

    session.flash('success', `${category.name} kategorisi güncellendi.`)
    return response.redirect('/product/categories')
  }

  /**
   * Kategori sil
   */
  async destroy({ params, response, session }: HttpContext) {
    const category = await ProductCategory.query().where('id', params.id).preload('products').first()

    if (!category) {
      session.flash('error', 'Silinecek kategori bulunamadı.')
      return response.redirect('/product/categories')
    }

    if (category.products && category.products.length > 0) {
      session.flash('error', `Bu kategoriye bağlı ${category.products.length} adet ürün bulunmaktadır. Önce ürünlerin kategorisini değiştirin.`)
      return response.redirect('/product/categories')
    }

    const name = category.name
    await category.delete()

    session.flash('success', `${name} kategorisi silindi.`)
    return response.redirect('/product/categories')
  }
}

import type { HttpContext } from '@adonisjs/core/http'
import ProductCategory from '../models/product_category.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class ProductCategoryController {
  /**
   * Kategori listesi
   */
  async index({ view, request }: HttpContext) {
    const q = (request.input('q') || '').trim()

    let query = ProductCategory.query()
      .withCount('products')
      .orderBy('sequence', 'asc')
      .orderBy('name', 'asc')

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
   * Yeni kategori kaydet + Audit Log
   */
  async store({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const sequence = Number(request.input('sequence')) || 10

    if (!name) {
      session.flash('error', 'Kategori adı zorunludur.')
      return response.redirect().back()
    }

    const category = await ProductCategory.create({
      name,
      sequence,
    })

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'product',
      action: 'Kategori Eklendi',
      summary: `"${category.name}" ürün kategorisi oluşturuldu.`,
      entityType: 'category',
      entityId: category.id,
    })

    session.flash('success', `"${category.name}" kategorisi oluşturuldu.`)
    return response.redirect('/product/settings')
  }

  /**
   * Kategori düzenleme formu
   */
  async show({ view, params, response, session }: HttpContext) {
    const categoryId = Number(params.id)
    if (!categoryId || Number.isNaN(categoryId) || categoryId <= 0) {
      session.flash('error', 'Geçersiz kategori ID.')
      return response.redirect('/product/settings')
    }

    const category = await ProductCategory.query()
      .where('id', categoryId)
      .withCount('products')
      .first()

    if (!category) {
      session.flash('error', 'Kategori bulunamadı.')
      return response.redirect('/product/settings')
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
   * Kategori güncelle + Audit Log
   */
  async update({ request, params, response, session }: HttpContext) {
    const categoryId = Number(params.id)
    if (!categoryId || Number.isNaN(categoryId) || categoryId <= 0) {
      session.flash('error', 'Geçersiz kategori ID.')
      return response.redirect('/product/settings')
    }

    const category = await ProductCategory.find(categoryId)
    if (!category) {
      session.flash('error', 'Güncellenecek kategori bulunamadı.')
      return response.redirect('/product/settings')
    }

    const name = (request.input('name') || '').trim()
    const sequence = Number(request.input('sequence')) || 10

    if (!name) {
      session.flash('error', 'Kategori adı boş olamaz.')
      return response.redirect().back()
    }

    category.name = name
    category.sequence = sequence
    await category.save()

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'product',
      action: 'Kategori Güncellendi',
      summary: `"${category.name}" ürün kategorisi güncellendi.`,
      entityType: 'category',
      entityId: category.id,
    })

    session.flash('success', `"${category.name}" kategorisi güncellendi.`)
    return response.redirect('/product/settings')
  }

  /**
   * Kategori sil + Audit Log (İlişkisel Bütünlük Kalkanı)
   */
  async destroy({ params, response, session }: HttpContext) {
    const categoryId = Number(params.id)
    if (!categoryId || Number.isNaN(categoryId) || categoryId <= 0) {
      session.flash('error', 'Geçersiz kategori ID.')
      return response.redirect('/product/settings')
    }

    const category = await ProductCategory.query()
      .where('id', categoryId)
      .preload('products')
      .first()

    if (!category) {
      session.flash('error', 'Silinecek kategori bulunamadı.')
      return response.redirect('/product/settings')
    }

    if (category.products && category.products.length > 0) {
      session.flash(
        'error',
        `Bu kategoriye bağlı ${category.products.length} adet ürün bulunmaktadır. Önce ürünlerin kategorisini değiştirin.`
      )
      return response.redirect('/product/settings')
    }

    const name = category.name
    await category.delete()

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'product',
      action: 'Kategori Silindi',
      summary: `"${name}" ürün kategorisi silindi.`,
      entityType: 'category',
      entityId: categoryId,
    })

    session.flash('success', `"${name}" kategorisi silindi.`)
    return response.redirect('/product/settings')
  }
}

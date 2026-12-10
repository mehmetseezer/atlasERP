import type { HttpContext } from '@adonisjs/core/http'
import ProductCategory from '../models/product_category.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'

export default class ProductCategoryController {
  /**
   * Hiyerarşik Kategori Listesi (/product/categories)
   */
  async index({ view, request, response }: HttpContext) {
    const q = (request.input('q') || '').trim()

    let query = ProductCategory.query()
      .preload('parent')
      .withCount('products')
      .orderBy('sequence', 'asc')
      .orderBy('name', 'asc')

    if (q) {
      query = query.whereILike('name', `%${q}%`)
    }

    if (request.input('export') === 'csv') {
      const rows = await query
      return sendCsvExport(
        response,
        'urun-kategorileri',
        [
          { header: 'Sıra', value: (c) => c.sequence },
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

    const categories = paginated.data.map((c) => ({
      id: c.id,
      name: c.name,
      parentId: c.parentId,
      parentName: c.parent ? c.parent.name : null,
      sequence: c.sequence,
      productCount: Number(c.$extras.products_count || 0),
    }))

    const stats = {
      total: allCategories.length,
      rootCount: allCategories.filter((c) => !c.parentId).length,
      subCount: allCategories.filter((c) => Boolean(c.parentId)).length,
    }

    return view.render('product::categories_list', {
      categories,
      allCategories,
      pagination: paginated.meta,
      stats,
      searchQuery: q,
    })
  }

  /**
   * Yeni kategori formu
   */
  async create({ view }: HttpContext) {
    const allCategories = await ProductCategory.query().orderBy('name', 'asc')
    return view.render('product::categories_form', { category: null, allCategories })
  }

  /**
   * Yeni kategori kaydet + Audit Log
   */
  async store({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const sequence = Number(request.input('sequence')) || 10
    const rawParent = request.input('parent_id')
    const parentId = rawParent && !Number.isNaN(Number(rawParent)) ? Number(rawParent) : null

    if (!name) {
      session.flash('error', 'Kategori adı zorunludur.')
      return response.redirect('/product/categories')
    }

    const category = await ProductCategory.create({
      name,
      parentId,
      sequence,
    })

    await audit.log({
      module: 'product',
      action: 'Kategori Eklendi',
      summary: `"${category.name}" ürün kategorisi oluşturuldu.`,
      entityType: 'category',
      entityId: category.id,
    })

    session.flash('success', `"${category.name}" kategorisi oluşturuldu.`)
    return response.redirect('/product/categories')
  }

  /**
   * Kategori düzenleme formu
   */
  async show({ view, params, response, session }: HttpContext) {
    const categoryId = Number(params.id)
    if (!categoryId || Number.isNaN(categoryId) || categoryId <= 0) {
      session.flash('error', 'Geçersiz kategori ID.')
      return response.redirect('/product/categories')
    }

    const [category, allCategories] = await Promise.all([
      ProductCategory.query().where('id', categoryId).withCount('products').first(),
      ProductCategory.query().whereNot('id', categoryId).orderBy('name', 'asc'),
    ])

    if (!category) {
      session.flash('error', 'Kategori bulunamadı.')
      return response.redirect('/product/categories')
    }

    return view.render('product::categories_form', {
      category: {
        id: category.id,
        name: category.name,
        parentId: category.parentId,
        sequence: category.sequence,
        productCount: Number(category.$extras.products_count || 0),
      },
      allCategories,
    })
  }

  /**
   * Kategori güncelle + Audit Log
   */
  async update({ request, params, response, session }: HttpContext) {
    const categoryId = Number(params.id)
    const category = await ProductCategory.find(categoryId)
    if (!category) {
      session.flash('error', 'Güncellenecek kategori bulunamadı.')
      return response.redirect('/product/categories')
    }

    const name = (request.input('name') || '').trim()
    const sequence = Number(request.input('sequence')) || 10
    const rawParent = request.input('parent_id')
    const parentId =
      rawParent && !Number.isNaN(Number(rawParent)) && Number(rawParent) !== categoryId
        ? Number(rawParent)
        : null

    if (!name) {
      session.flash('error', 'Kategori adı boş olamaz.')
      return response.redirect().back()
    }

    category.name = name
    category.parentId = parentId
    category.sequence = sequence
    await category.save()

    await audit.log({
      module: 'product',
      action: 'Kategori Güncellendi',
      summary: `"${category.name}" ürün kategorisi güncellendi.`,
      entityType: 'category',
      entityId: category.id,
    })

    session.flash('success', `"${category.name}" kategorisi güncellendi.`)
    return response.redirect('/product/categories')
  }

  /**
   * Kategori sil + İlişkisel Bütünlük Kalkanı
   */
  async destroy({ params, response, session }: HttpContext) {
    const categoryId = Number(params.id)
    const category = await ProductCategory.query()
      .where('id', categoryId)
      .preload('products')
      .preload('children')
      .first()

    if (!category) {
      session.flash('error', 'Silinecek kategori bulunamadı.')
      return response.redirect('/product/categories')
    }

    if (category.products && category.products.length > 0) {
      session.flash(
        'error',
        `Bu kategoriye bağlı ${category.products.length} adet ürün bulunmaktadır. Önce ürünlerin kategorisini değiştirin.`
      )
      return response.redirect('/product/categories')
    }

    if (category.children && category.children.length > 0) {
      session.flash(
        'error',
        `Bu kategoriye bağlı ${category.children.length} adet alt kategori bulunmaktadır. Önce alt kategorileri taşıyın veya silin.`
      )
      return response.redirect('/product/categories')
    }

    const name = category.name
    await category.delete()

    await audit.log({
      module: 'product',
      action: 'Kategori Silindi',
      summary: `"${name}" ürün kategorisi silindi.`,
      entityType: 'category',
      entityId: categoryId,
    })

    session.flash('success', `"${name}" kategorisi silindi.`)
    return response.redirect('/product/categories')
  }
}

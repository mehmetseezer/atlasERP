import type { HttpContext } from '@adonisjs/core/http'

export default class ProductController {
  /**
   * Ürün listesi
   */
  async index({ view }: HttpContext) {
    const products = [
      { id: 1, name: 'MacBook Pro 16"', category: 'Elektronik', price: 84999, stock: 12, status: 'active' },
      { id: 2, name: 'iPhone 16 Pro', category: 'Elektronik', price: 69999, stock: 45, status: 'active' },
      { id: 3, name: 'AirPods Pro 3', category: 'Aksesuar', price: 12999, stock: 120, status: 'active' },
      { id: 4, name: 'iPad Air M3', category: 'Elektronik', price: 34999, stock: 0, status: 'draft' },
      { id: 5, name: 'Apple Watch Ultra 3', category: 'Aksesuar', price: 29999, stock: 8, status: 'active' },
    ]

    return view.render('product::list', { products })
  }

  /**
   * Yeni ürün formu
   */
  async create({ view }: HttpContext) {
    const categories = [
      { id: 1, name: 'Elektronik' },
      { id: 2, name: 'Aksesuar' },
      { id: 3, name: 'Yazılım' },
    ]

    return view.render('product::form', { categories })
  }

  /**
   * Ürün detayı
   */
  async show({ view, params }: HttpContext) {
    const product = {
      id: params.id,
      name: 'MacBook Pro 16"',
      category: 'Elektronik',
      price: 84999,
      stock: 12,
      internalRef: 'MBP-16-2024',
      description: 'Apple M4 Pro çip, 18 GB RAM, 512 GB SSD',
      status: 'active',
    }

    return view.render('product::form', { product, categories: [] })
  }
}

import type { HttpContext } from '@adonisjs/core/http'

export default class SalesOrderController {
  async index({ view }: HttpContext) {
    const orders = [
      { id: 1, ref: 'SO-2026-0042', customer: 'Mehmet Yılmaz', date: '2026-08-27', total: 154_997, status: 'confirmed', itemCount: 2 },
      { id: 2, ref: 'SO-2026-0041', customer: 'Can Özkan', date: '2026-08-26', total: 69_999, status: 'draft', itemCount: 1 },
      { id: 3, ref: 'SO-2026-0040', customer: 'Burak Arslan', date: '2026-08-25', total: 42_997, status: 'sent', itemCount: 3 },
      { id: 4, ref: 'SO-2026-0039', customer: 'Deniz Şahin', date: '2026-08-24', total: 12_999, status: 'confirmed', itemCount: 1 },
      { id: 5, ref: 'SO-2026-0038', customer: 'Elif Kaya', date: '2026-08-23', total: 84_999, status: 'cancelled', itemCount: 1 },
      { id: 6, ref: 'SO-2026-0037', customer: 'Mehmet Yılmaz', date: '2026-08-22', total: 297_996, status: 'done', itemCount: 4 },
    ]

    const stats = {
      draft: orders.filter((o) => o.status === 'draft').length,
      confirmed: orders.filter((o) => o.status === 'confirmed').length,
      totalRevenue: orders.filter((o) => o.status === 'done').reduce((s, o) => s + o.total, 0),
    }

    return view.render('sales::list', { orders, stats })
  }

  async create({ view }: HttpContext) {
    return view.render('sales::form', { order: null })
  }

  async show({ view, params }: HttpContext) {
    const order = {
      id: params.id,
      ref: 'SO-2026-0042',
      customer: 'Mehmet Yılmaz',
      date: '2026-08-27',
      status: 'confirmed',
      lines: [
        { product: 'MacBook Pro 16"', qty: 1, unitPrice: 84_999, subtotal: 84_999 },
        { product: 'iPhone 16 Pro', qty: 1, unitPrice: 69_999, subtotal: 69_999 },
      ],
      total: 154_998,
      notes: 'Kargo ile gönderilecek',
    }

    return view.render('sales::form', { order })
  }
}

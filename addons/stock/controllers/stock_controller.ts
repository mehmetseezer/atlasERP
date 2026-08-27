import type { HttpContext } from '@adonisjs/core/http'

export default class StockController {
  /**
   * Stok genel bakış
   */
  async index({ view }: HttpContext) {
    const stats = {
      totalLocations: 4,
      totalValue: 1_250_000,
      pendingMoves: 7,
      lowStock: 3,
    }

    const recentMoves = [
      { id: 1, product: 'MacBook Pro 16"', from: 'Tedarikçi', to: 'Ana Depo', qty: 20, date: '2026-08-27', status: 'done' },
      { id: 2, product: 'iPhone 16 Pro', from: 'Ana Depo', to: 'Mağaza', qty: 10, date: '2026-08-26', status: 'done' },
      { id: 3, product: 'AirPods Pro 3', from: 'Tedarikçi', to: 'Ana Depo', qty: 50, date: '2026-08-25', status: 'pending' },
    ]

    return view.render('stock::overview', { stats, recentMoves })
  }

  /**
   * Stok hareketleri listesi
   */
  async movements({ view }: HttpContext) {
    const movements = [
      { id: 1, product: 'MacBook Pro 16"', from: 'Tedarikçi', to: 'Ana Depo', qty: 20, date: '2026-08-27', status: 'done', ref: 'WH/IN/00042' },
      { id: 2, product: 'iPhone 16 Pro', from: 'Ana Depo', to: 'İstanbul Mağaza', qty: 10, date: '2026-08-26', status: 'done', ref: 'WH/OUT/00038' },
      { id: 3, product: 'AirPods Pro 3', from: 'Tedarikçi', to: 'Ana Depo', qty: 50, date: '2026-08-25', status: 'pending', ref: 'WH/IN/00043' },
      { id: 4, product: 'iPad Air M3', from: 'Ana Depo', to: 'Ankara Depo', qty: 15, date: '2026-08-24', status: 'done', ref: 'WH/INT/00012' },
      { id: 5, product: 'Apple Watch Ultra 3', from: 'Tedarikçi', to: 'Ana Depo', qty: 30, date: '2026-08-23', status: 'cancelled', ref: 'WH/IN/00041' },
      { id: 6, product: 'MacBook Pro 16"', from: 'Ana Depo', to: 'Müşteri', qty: 2, date: '2026-08-22', status: 'done', ref: 'WH/OUT/00037' },
    ]

    return view.render('stock::movements', { movements })
  }
}
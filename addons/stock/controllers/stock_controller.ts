import type { HttpContext } from '@adonisjs/core/http'
import StockMove from '../models/stock_move.ts'
import StockLocation from '../models/stock_location.ts'
import stockService from '../services/stock_service.ts'

export default class StockController {
  /**
   * 📊 Stok Genel Bakış ve İstatistikler
   */
  async index({ view }: HttpContext) {
    // 1. Veri Kaynakları & Servis Çağrıları
    const [locations, valuation, allMoves] = await Promise.all([
      StockLocation.all(),
      stockService.getInventoryValuation(),
      StockMove.query().preload('sourceLocation').preload('destinationLocation').orderBy('id', 'desc'),
    ])

    // 2. İstatistik Değişkenleri
    const stats = {
      totalLocations: locations.length || 2,
      totalValue: valuation.totalValue,
      pendingMoves: allMoves.filter((m) => m.status === 'pending' || m.status === 'draft').length,
      lowStock: valuation.lowStockCount,
    }

    // 3. Son Hareketler Listesi
    const recentMoves = allMoves.slice(0, 8).map((move) => ({
      id: move.id,
      ref: move.reference,
      product: move.productName,
      from: move.sourceLocation ? move.sourceLocation.name : 'Dış Kaynak',
      to: move.destinationLocation ? move.destinationLocation.name : 'Müşteri',
      qty: move.quantity,
      date: move.createdAt ? move.createdAt.toFormat('yyyy-MM-dd HH:mm') : '—',
      status: move.status,
    }))

    // 4. View Render
    return view.render('stock::overview', { stats, recentMoves })
  }

  /**
   * 📋 Stok Hareketleri Listesi
   */
  async movements({ view, request }: HttpContext) {
    // 1. Parametreler & Filtreler
    const searchQuery = request.input('q', '').trim()

    // 2. Sorgu Oluşturma
    let query = StockMove.query().preload('sourceLocation').preload('destinationLocation').orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('reference', `%${searchQuery}%`)
          .orWhereILike('product_name', `%${searchQuery}%`)
      })
    }

    const rawMoves = await query

    // 3. View Verisi Formatlama
    const movements = rawMoves.map((move) => ({
      id: move.id,
      ref: move.reference,
      product: move.productName,
      from: move.sourceLocation ? move.sourceLocation.name : 'Dış Kaynak',
      to: move.destinationLocation ? move.destinationLocation.name : 'Müşteri',
      qty: move.quantity,
      date: move.createdAt ? move.createdAt.toFormat('yyyy-MM-dd HH:mm') : '—',
      status: move.status,
    }))

    // 4. View Render
    return view.render('stock::movements', { movements, searchQuery })
  }
}
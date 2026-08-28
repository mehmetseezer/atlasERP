import type { HttpContext } from '@adonisjs/core/http'
import StockMove from '../models/stock_move.ts'
import StockLocation from '../models/stock_location.ts'
import ProductTemplate from '../../product/models/product_template.ts'

export default class StockController {
  /**
   * Stok genel bakış
   */
  async index({ view }: HttpContext) {
    const locations = await StockLocation.all()
    const allMoves = await StockMove.query().preload('sourceLocation').preload('destinationLocation').orderBy('id', 'desc')
    const products = await ProductTemplate.query().where('status', 'active')

    // Calculate total inventory valuation
    // Product count on hand * price
    const stockMap = new Map<number, number>()
    for (const move of allMoves) {
      if (move.status === 'done') {
        const current = stockMap.get(move.productId) || 0
        if (move.destinationLocationId === 1) {
          stockMap.set(move.productId, current + move.quantity)
        } else if (move.sourceLocationId === 1) {
          stockMap.set(move.productId, current - move.quantity)
        }
      }
    }

    let totalValue = 0
    let lowStockCount = 0

    for (const p of products) {
      const qty = stockMap.get(p.id) || 0
      totalValue += qty * Number(p.price || 0)
      if (qty <= 3) {
        lowStockCount++
      }
    }

    const stats = {
      totalLocations: locations.length || 2,
      totalValue: totalValue,
      pendingMoves: allMoves.filter((m) => m.status === 'pending' || m.status === 'draft').length,
      lowStock: lowStockCount,
    }

    const recentMoves = allMoves.slice(0, 8).map((m) => ({
      id: m.id,
      ref: m.reference,
      product: m.productName,
      from: m.sourceLocation ? m.sourceLocation.name : 'Dış Kaynak',
      to: m.destinationLocation ? m.destinationLocation.name : 'Müşteri',
      qty: m.quantity,
      date: m.createdAt ? m.createdAt.toFormat('yyyy-MM-dd HH:mm') : '—',
      status: m.status,
    }))

    return view.render('stock::overview', { stats, recentMoves })
  }

  /**
   * Stok hareketleri listesi
   */
  async movements({ view, request }: HttpContext) {
    const q = request.input('q', '').trim()

    let query = StockMove.query().preload('sourceLocation').preload('destinationLocation').orderBy('id', 'desc')

    if (q) {
      query = query.where((builder) => {
        builder
          .whereILike('reference', `%${q}%`)
          .orWhereILike('product_name', `%${q}%`)
      })
    }

    const rawMoves = await query

    const movements = rawMoves.map((m) => ({
      id: m.id,
      ref: m.reference,
      product: m.productName,
      from: m.sourceLocation ? m.sourceLocation.name : 'Dış Kaynak',
      to: m.destinationLocation ? m.destinationLocation.name : 'Müşteri',
      qty: m.quantity,
      date: m.createdAt ? m.createdAt.toFormat('yyyy-MM-dd HH:mm') : '—',
      status: m.status,
    }))

    return view.render('stock::movements', { movements, searchQuery: q })
  }
}
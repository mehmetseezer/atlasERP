import type { HttpContext } from '@adonisjs/core/http'
import StockMove from '../models/stock_move.ts'
import StockLocation from '../models/stock_location.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import stockService from '../services/stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class StockController {
  /**
   * 📊 Stok Genel Bakış ve Odoo Operasyon Panosu
   */
  async index({ view }: HttpContext) {
    const [locations, valuation, opSummary, allMoves] = await Promise.all([
      StockLocation.all(),
      stockService.getInventoryValuation(),
      stockService.getOperationSummary(),
      StockMove.query().preload('sourceLocation').preload('destinationLocation').orderBy('id', 'desc'),
    ])

    const stats = {
      totalLocations: locations.length || 2,
      totalValue: valuation.totalValue,
      totalItems: valuation.totalItems,
      pendingMoves: allMoves.filter((m) => m.status === 'pending' || m.status === 'draft').length,
      lowStock: valuation.lowStockCount,
    }

    const mapMove = (move: any) => ({
      id: move.id,
      ref: move.reference,
      product: move.productName,
      from: move.sourceLocation ? move.sourceLocation.name : 'Dış Kaynak',
      to: move.destinationLocation ? move.destinationLocation.name : 'Müşteri',
      qty: move.quantity,
      date: move.createdAt ? move.createdAt.toFormat('yyyy-MM-dd HH:mm') : '—',
      status: move.status,
    })

    const incomingMoves = allMoves
      .filter((m) => m.reference.startsWith('WH/IN') || m.reference.startsWith('INIT'))
      .slice(0, 5)
      .map(mapMove)

    const outgoingMoves = allMoves
      .filter((m) => m.reference.startsWith('WH/OUT'))
      .slice(0, 5)
      .map(mapMove)

    return view.render('stock::overview', {
      stats,
      valuation,
      opSummary,
      incomingMoves,
      outgoingMoves,
      recentIn: incomingMoves,
      recentOut: outgoingMoves,
    })
  }

  /**
   * 📋 Stok Hareketleri Listesi & Odoo Tarzı Giriş/Çıkış/Transfer Sekmeleri
   */
  async movements({ view, request }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()
    const typeFilter = request.input('type', 'all') // 'all' | 'in' | 'out' | 'int'

    let query = StockMove.query().preload('sourceLocation').preload('destinationLocation').orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('reference', `%${searchQuery}%`)
          .orWhereILike('product_name', `%${searchQuery}%`)
      })
    }

    if (typeFilter === 'in') {
      query = query.whereILike('reference', 'WH/IN%')
    } else if (typeFilter === 'out') {
      query = query.whereILike('reference', 'WH/OUT%')
    } else if (typeFilter === 'int') {
      query = query.where((builder) => {
        builder.whereILike('reference', 'WH/INT%').orWhereILike('reference', 'INIT%')
      })
    }

    const rawMoves = await query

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

    return view.render('stock::movements', {
      movements,
      searchQuery,
      typeFilter,
    })
  }

  /**
   * ➕ Yeni Dahili Transfer / Stok Hareketi Formu (Odoo Dahili Transfer)
   */
  async createMovement({ view }: HttpContext) {
    const [products, locations] = await Promise.all([
      ProductTemplate.query().where('status', 'active').where('type', 'storable').orderBy('name', 'asc'),
      StockLocation.query().orderBy('name', 'asc'),
    ])

    return view.render('stock::movement_form', {
      products,
      locations,
    })
  }

  /**
   * 💾 Yeni Stok Hareketi Kaydet + Otomatik Audit Log
   */
  async storeMovement({ request, response, session }: HttpContext) {
    const productId = Number(request.input('product_id'))
    const sourceLocationId = Number(request.input('source_location_id'))
    const destinationLocationId = Number(request.input('destination_location_id'))
    const quantity = Number(request.input('quantity'))
    const notes = (request.input('notes') || '').trim()

    if (!productId || !sourceLocationId || !destinationLocationId || quantity <= 0) {
      session.flash('error', 'Lütfen tüm alanları eksiksiz ve geçerli bir miktar girerek doldurun.')
      return response.redirect().back()
    }

    if (sourceLocationId === destinationLocationId) {
      session.flash('error', 'Çıkış ve varış lokasyonu aynı olamaz.')
      return response.redirect().back()
    }

    const product = await ProductTemplate.find(productId)
    if (!product) {
      session.flash('error', 'Seçilen ürün bulunamadı.')
      return response.redirect().back()
    }

    const [srcLoc, destLoc] = await Promise.all([
      StockLocation.find(sourceLocationId),
      StockLocation.find(destinationLocationId),
    ])

    const now = new Date()
    const ref = `WH/INT/${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${Math.floor(1000 + Math.random() * 9000)}`

    const move = await stockService.recordMove({
      reference: ref,
      productId: product.id,
      productName: product.name,
      sourceLocationId,
      destinationLocationId,
      quantity,
      status: 'done',
    })

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'stock',
      action: 'Dahili Transfer Yapıldı',
      summary: `"${product.name}" (${quantity} adet) transfer edildi.`,
      details: `Referans: ${ref}, Çıkış: ${srcLoc?.name || '—'} ➔ Varış: ${destLoc?.name || '—'}${notes ? ', Not: ' + notes : ''}`,
      entityType: 'stock_move',
      entityId: move.id,
    })

    session.flash('success', `"${product.name}" için ${quantity} adetlik transfer (${ref}) başarıyla gerçekleştirildi.`)
    return response.redirect('/stock/movements')
  }
}
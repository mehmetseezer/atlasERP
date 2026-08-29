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
      StockLocation.query().orderBy('name', 'asc'),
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

    const mapMove = (move: StockMove) => ({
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

  /**
   * 📦 Manuel Stok Sayımı & Düzeltme Fişi (Odoo Inventory Adjustment)
   */
  async adjustments({ view, request }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()
    const [products, stockMap, locations] = await Promise.all([
      ProductTemplate.query().where('status', 'active').where('type', 'storable').preload('category').orderBy('name', 'asc'),
      stockService.getStockOnHandMap(),
      StockLocation.all(),
    ])

    let items = products.map((p) => {
      const currentStock = stockMap.get(p.id) || 0
      return {
        id: p.id,
        name: p.name,
        code: p.internalRef || p.barcode || `PRD-${p.id}`,
        category: p.category ? p.category.name : 'Genel',
        cost: Number(p.cost || p.price || 0),
        currentStock,
        uom: 'Adet',
      }
    })

    if (searchQuery) {
      items = items.filter((i) =>
        i.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        i.code.toLowerCase().includes(searchQuery.toLowerCase())
      )
    }

    const totalPhysicalItems = items.reduce((sum, i) => sum + i.currentStock, 0)

    return view.render('stock::adjustments', {
      items,
      totalPhysicalItems,
      searchQuery,
      locations,
    })
  }

  /**
   * ⚡ Stok Sayım Farkını Onayla & Düzeltme Hareketi Oluştur
   */
  async applyAdjustment({ request, response, session }: HttpContext) {
    const productId = Number(request.input('product_id'))
    const countedQty = Number(request.input('counted_quantity'))
    const reason = (request.input('reason') || 'Periyodik Depo Fiili Sayım Düzeltmesi').trim()

    if (!productId || isNaN(countedQty) || countedQty < 0) {
      session.flash('error', 'Lütfen geçerli bir ürün ve sayım miktarı giriniz.')
      return response.redirect().back()
    }

    const product = await ProductTemplate.find(productId)
    if (!product) {
      session.flash('error', 'Ürün bulunamadı.')
      return response.redirect().back()
    }

    const currentStock = await stockService.getProductStock(productId)
    const diff = countedQty - currentStock

    if (diff === 0) {
      session.flash('warning', `"${product.name}" için girilen miktar mevcut stokla (${currentStock}) aynı olduğundan düzeltme yapılmadı.`)
      return response.redirect().back()
    }

    const now = new Date()
    const ref = `WH/ADJ/${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${Math.floor(1000 + Math.random() * 9000)}`

    // Dinamik sistem lokasyonlarını çöz
    const sysLocs = await stockService.getSystemLocations()

    // diff > 0 (Fazlalık) -> Düzeltme lokasyonundan Ana depoya giriş
    // diff < 0 (Eksiklik / Fire) -> Ana depodan Düzeltme lokasyonuna çıkış
    const sourceLocationId = diff > 0 ? sysLocs.adjustment.id : sysLocs.internal.id
    const destinationLocationId = diff > 0 ? sysLocs.internal.id : sysLocs.adjustment.id
    const moveQty = Math.abs(diff)

    const move = await stockService.recordMove({
      reference: ref,
      productId: product.id,
      productName: product.name,
      sourceLocationId,
      destinationLocationId,
      quantity: moveQty,
      status: 'done',
    })

    // 📜 Çekirdek Denetim İzi
    await audit.log({
      module: 'stock',
      action: 'Stok Sayım Düzeltmesi',
      summary: `"${product.name}" stok sayımı düzeltildi (${currentStock} ➔ ${countedQty} ${diff > 0 ? '+' + diff : diff} fark).`,
      details: `Referans: ${ref}, Gerekçe: ${reason}`,
      entityType: 'stock_move',
      entityId: move.id,
    })

    session.flash('success', `"${product.name}" stok miktarı ${currentStock} ➔ ${countedQty} olarak eşitlendi (${ref}).`)
    return response.redirect('/stock/adjustments')
  }
}
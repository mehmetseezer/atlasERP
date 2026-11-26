import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import StockMove from '../models/stock_move.ts'
import StockLocation from '../models/stock_location.ts'
import StockLot from '../models/stock_lot.ts'
import StockOrderpoint from '../models/stock_orderpoint.ts'
import StockTransfer from '../models/stock_transfer.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import Contact from '../../contacts/models/contact.ts'
import stockService from '../services/stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import {
  DEFAULT_STOCK_CONFIG,
  isStockTransferStatus,
  getStockMoveStatusMeta,
} from '../constants.ts'

export default class StockController {
  /**
   * 📊 Stok Genel Bakış ve Odoo Operasyon Panosu
   */
  async index({ view }: HttpContext) {
    const [locations, valuation, opSummary, allMoves] = await Promise.all([
      StockLocation.query().orderBy('name', 'asc'),
      stockService.getInventoryValuation(),
      stockService.getOperationSummary(),
      StockMove.query()
        .preload('sourceLocation')
        .preload('destinationLocation')
        .orderBy('id', 'desc'),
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
      statusMeta: getStockMoveStatusMeta(move.status),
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

    let query = StockMove.query()
      .preload('sourceLocation')
      .preload('destinationLocation')
      .orderBy('id', 'desc')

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

    const paginatedMoves = await paginateQuery(query, parsePagination(request))

    const movements = paginatedMoves.data.map((move) => ({
      id: move.id,
      ref: move.reference,
      product: move.productName,
      from: move.sourceLocation ? move.sourceLocation.name : 'Dış Kaynak',
      to: move.destinationLocation ? move.destinationLocation.name : 'Müşteri',
      qty: move.quantity,
      date: move.createdAt ? move.createdAt.toFormat('yyyy-MM-dd HH:mm') : '—',
      status: move.status,
      statusMeta: getStockMoveStatusMeta(move.status),
    }))

    return view.render('stock::movements', {
      movements,
      pagination: paginatedMoves.meta,
      searchQuery,
      typeFilter,
    })
  }

  /**
   * ➕ Yeni Dahili Transfer / Stok Hareketi Formu (Odoo Dahili Transfer)
   */
  async createMovement({ view }: HttpContext) {
    const [products, locations] = await Promise.all([
      ProductTemplate.query()
        .where('status', 'active')
        .where('type', 'storable')
        .orderBy('name', 'asc'),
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
    const rawProductId = Number(request.input('product_id'))
    const rawSourceId = Number(request.input('source_location_id'))
    const rawDestId = Number(request.input('destination_location_id'))
    const quantity = Math.max(1, Number(request.input('quantity')) || 0)
    const notes = (request.input('notes') || '').trim()

    if (
      !rawProductId ||
      Number.isNaN(rawProductId) ||
      !rawSourceId ||
      Number.isNaN(rawSourceId) ||
      !rawDestId ||
      Number.isNaN(rawDestId) ||
      quantity <= 0
    ) {
      session.flash('error', 'Lütfen tüm alanları eksiksiz ve geçerli bir miktar girerek doldurun.')
      return response.redirect().back()
    }

    if (rawSourceId === rawDestId) {
      session.flash('error', 'Çıkış ve varış lokasyonu aynı olamaz.')
      return response.redirect().back()
    }

    const product = await ProductTemplate.find(rawProductId)
    if (!product) {
      session.flash('error', 'Seçilen ürün bulunamadı.')
      return response.redirect().back()
    }

    const [srcLoc, destLoc] = await Promise.all([
      StockLocation.find(rawSourceId),
      StockLocation.find(rawDestId),
    ])

    const ref = await generateSequence(StockMove, {
      prefix: 'WH/INT',
      year: true,
      padding: 4,
      column: 'reference',
    })

    const move = await stockService.recordMove({
      reference: ref,
      productId: product.id,
      productName: product.name,
      sourceLocationId: rawSourceId,
      destinationLocationId: rawDestId,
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

    session.flash(
      'success',
      `"${product.name}" için ${quantity} adetlik transfer (${ref}) başarıyla gerçekleştirildi.`
    )
    return response.redirect('/stock/movements')
  }

  /**
   * 📦 Manuel Stok Sayımı & Düzeltme Fişi (Odoo Inventory Adjustment)
   */
  async adjustments({ view, request }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()
    const [products, stockMap, locations] = await Promise.all([
      ProductTemplate.query()
        .where('status', 'active')
        .where('type', 'storable')
        .preload('category')
        .orderBy('name', 'asc'),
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
      items = items.filter(
        (i) =>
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
    const rawProductId = Number(request.input('product_id'))
    const countedQty = Number(request.input('counted_quantity'))
    const reason = (request.input('reason') || 'Periyodik Depo Fiili Sayım Düzeltmesi').trim()

    if (!rawProductId || Number.isNaN(rawProductId) || Number.isNaN(countedQty) || countedQty < 0) {
      session.flash('error', 'Lütfen geçerli bir ürün ve sayım miktarı giriniz.')
      return response.redirect().back()
    }

    const product = await ProductTemplate.find(rawProductId)
    if (!product) {
      session.flash('error', 'Ürün bulunamadı.')
      return response.redirect().back()
    }

    const currentStock = await stockService.getProductStock(rawProductId)
    const diff = countedQty - currentStock

    if (diff === 0) {
      session.flash(
        'warning',
        `"${product.name}" için girilen miktar mevcut stokla (${currentStock}) aynı olduğundan düzeltme yapılmadı.`
      )
      return response.redirect().back()
    }

    const ref = await generateSequence(StockMove, {
      prefix: 'WH/ADJ',
      year: true,
      padding: 4,
      column: 'reference',
    })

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

    session.flash(
      'success',
      `"${product.name}" stok miktarı ${currentStock} ➔ ${countedQty} olarak eşitlendi (${ref}).`
    )
    return response.redirect('/stock/adjustments')
  }

  /**
   * 🏷️ Lot ve Seri Numaraları Takip Listesi
   */
  async lots({ view, request }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()

    let query = StockLot.query().preload('product').orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((q) => {
        q.whereILike('name', `%${searchQuery}%`).orWhereHas('product', (pq) => {
          pq.whereILike('name', `%${searchQuery}%`)
        })
      })
    }

    const [lots, products] = await Promise.all([
      query,
      ProductTemplate.query()
        .where('status', 'active')
        .where('type', 'storable')
        .orderBy('name', 'asc'),
    ])

    const expiringSoonCount = lots.filter((l) => l.expirationStatus === 'expiring_soon').length
    const expiredCount = lots.filter((l) => l.expirationStatus === 'expired').length
    const totalOnHand = lots.reduce((sum, l) => sum + (Number(l.onHand) || 0), 0)

    return view.render('stock::lots', {
      lots,
      products,
      searchQuery,
      expiringSoonCount,
      expiredCount,
      totalOnHand,
    })
  }

  /**
   * 💾 Yeni Lot / Seri Numarası Kaydet
   */
  async storeLot({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const productId = Number(request.input('product_id'))
    const expirationDate = request.input('expiration_date') || null
    const onHand = Math.max(0, Number(request.input('on_hand')) || 0)
    const notes = request.input('notes') ? String(request.input('notes')).trim() : null

    if (!name || !productId || Number.isNaN(productId)) {
      session.flash('error', 'Lot/Seri numarası ve ürün seçimi zorunludur.')
      return response.redirect().back()
    }

    const product = await ProductTemplate.find(productId)
    if (!product) {
      session.flash('error', 'Ürün bulunamadı.')
      return response.redirect().back()
    }

    const lot = await StockLot.create({
      name,
      productId,
      expirationDate: expirationDate ? DateTime.fromISO(expirationDate) : null,
      onHand,
      notes,
    })

    await audit.log({
      module: 'stock',
      action: 'Lot / Seri No Oluşturuldu',
      summary: `"${product.name}" için [${lot.name}] Lot/Seri kaydı açıldı.`,
      details: `Stok Miktarı: ${onHand}, SKT: ${expirationDate || 'Belirtilmedi'}`,
      entityType: 'stock_lot',
      entityId: lot.id,
    })

    session.flash('success', `[${lot.name}] başarıyla kaydedildi.`)
    return response.redirect('/stock/lots')
  }

  /**
   * 🔍 Uçtan Uca Lot İzlenebilirlik Raporu (Traceability Matrix)
   */
  async lotTraceability({ params, response, session, view }: HttpContext) {
    const lotId = Number(params.id)
    if (!lotId || Number.isNaN(lotId)) {
      session.flash('error', 'Geçersiz lot ID.')
      return response.redirect('/stock/lots')
    }

    const lot = await StockLot.query().where('id', lotId).preload('product').first()
    if (!lot) {
      session.flash('error', 'Lot kaydı bulunamadı.')
      return response.redirect('/stock/lots')
    }

    // Bu lota ait stok hareketlerini ve transferleri getir
    const moves = await StockMove.query()
      .where((q) => {
        q.where('lot_id', lot.id).orWhere('lot_name', lot.name)
      })
      .preload('sourceLocation')
      .preload('destinationLocation')
      .orderBy('scheduled_date', 'asc')

    // Upstream (Giriş) Verileri: Tedarikçi / Mal Kabul
    const upstreamData = moves
      .filter(
        (m) =>
          m.reference.startsWith('IN-') ||
          m.reference.startsWith('PO-') ||
          m.reference.startsWith('REC-') ||
          m.reference.startsWith('WH/IN')
      )
      .map((m) => ({
        supplierName: 'Tedarikçi Girişi (Satın Alma)',
        date: m.scheduledDate
          ? m.scheduledDate.toFormat
            ? m.scheduledDate.toFormat('dd.MM.yyyy')
            : String(m.scheduledDate)
          : '-',
        reference: m.reference,
        quantity: m.quantity,
      }))

    // MRP (Üretim) Verileri
    const mrpData = moves
      .filter((m) => m.reference.startsWith('MO-') || m.reference.startsWith('PROD-'))
      .map((m) => ({
        moReference: m.reference,
        status: m.status === 'done' ? 'Tamamlandı' : 'İşlemde',
        productName: lot.product?.name || 'Üretilen Mamul',
      }))

    // Downstream (Çıkış) Verileri: Satış & Müşteri Sevkiyatı
    const downstreamData = moves
      .filter(
        (m) =>
          m.reference.startsWith('OUT-') ||
          m.reference.startsWith('SO-') ||
          m.reference.startsWith('SHP-') ||
          m.reference.startsWith('DEL-') ||
          m.reference.startsWith('WH/OUT')
      )
      .map((m) => ({
        customerName: 'Müşteri Sevkiyatı',
        date: m.scheduledDate
          ? m.scheduledDate.toFormat
            ? m.scheduledDate.toFormat('dd.MM.yyyy')
            : String(m.scheduledDate)
          : '-',
        orderReference: m.reference,
        quantity: m.quantity,
      }))

    return view.render('stock::lot_traceability', {
      lot,
      moves,
      upstreamData,
      mrpData,
      downstreamData,
    })
  }

  /**
   * ⚙️ Otomatik İkmal Kuralları (Reordering Rules & Forecasted Virtual Stock)
   */
  async orderpoints({ view }: HttpContext) {
    const { default: procurementService } = await import('../services/procurement_service.ts')
    const { default: Bom } = await import('../../mrp/models/bom.ts')

    const [orderpoints, products, suppliers, forecastMap, boms] = await Promise.all([
      StockOrderpoint.query().preload('product').preload('supplier').orderBy('id', 'desc'),
      ProductTemplate.query()
        .where('status', 'active')
        .where('type', 'storable')
        .orderBy('name', 'asc'),
      Contact.query().where('is_supplier', true).orderBy('name', 'asc'),
      procurementService.getForecastedStockMap(),
      Bom.query()
        .orderBy('name', 'asc')
        .catch(() => []),
    ])

    const bomProductMap = new Map<number, any>()
    for (const b of boms) {
      bomProductMap.set(Number(b.productId), b)
    }

    const formattedOrderpoints = orderpoints.map((op) => {
      const forecast = forecastMap.get(op.productId) || {
        onHand: 0,
        incoming: 0,
        outgoing: 0,
        virtual: 0,
      }

      const bom = bomProductMap.get(op.productId)
      const route: 'manufacture' | 'buy' = bom ? 'manufacture' : 'buy'
      const isCritical = forecast.virtual < Number(op.minQty)

      return {
        id: op.id,
        productId: op.productId,
        productName: op.product ? op.product.name : '—',
        supplierName: op.supplier ? op.supplier.name : 'Varsayılan Tedarikçi',
        bomName: bom ? bom.name : null,
        route,
        minQty: Number(op.minQty),
        maxQty: Number(op.maxQty),
        qtyMultiple: Number(op.qtyMultiple),
        leadDays: op.leadDays,
        autoTrigger: op.autoTrigger,
        onHand: forecast.onHand,
        incoming: forecast.incoming,
        outgoing: forecast.outgoing,
        virtual: forecast.virtual,
        isCritical,
      }
    })

    return view.render('stock::orderpoints', {
      orderpoints: formattedOrderpoints,
      products,
      suppliers,
    })
  }

  /**
   * ➕ Yeni Otomatik İkmal Kuralı Kaydet
   */
  async storeOrderpoint({ request, response, session }: HttpContext) {
    const rawProductId = Number(request.input('product_id'))
    if (!rawProductId || Number.isNaN(rawProductId)) {
      session.flash('error', 'Lütfen kural için geçerli bir ürün seçiniz.')
      return response.redirect().back()
    }

    const rawSupplierId = Number(request.input('supplier_id'))
    const supplierId = !Number.isNaN(rawSupplierId) && rawSupplierId > 0 ? rawSupplierId : null
    const minQty = Math.max(0, Number(request.input('min_qty')) || 10)
    const maxQty = Math.max(minQty, Number(request.input('max_qty')) || 50)
    const qtyMultiple = Math.max(1, Number(request.input('qty_multiple')) || 1)
    const leadDays = Math.max(0, Number(request.input('lead_days')) || 3)
    const autoTrigger =
      request.input('auto_trigger') === 'on' || request.input('auto_trigger') === 'true'

    const product = await ProductTemplate.find(rawProductId)

    await StockOrderpoint.create({
      productId: rawProductId,
      supplierId,
      minQty,
      maxQty,
      qtyMultiple,
      leadDays,
      autoTrigger,
    })

    await audit.log({
      module: 'stock',
      action: 'İkmal Kuralı Oluşturuldu',
      summary: `"${product?.name || 'Ürün'}" için Min: ${minQty}, Max: ${maxQty} ikmal kuralı tanımlandı.`,
      entityType: 'stock_orderpoint',
    })

    session.flash('success', `"${product?.name || 'Ürün'}" için otomatik ikmal kuralı kaydedildi.`)
    return response.redirect('/stock/orderpoints')
  }

  /**
   * 🗑️ İkmal Kuralını Sil
   */
  async deleteOrderpoint({ params, response, session }: HttpContext) {
    const opId = Number(params.id)
    if (!opId || Number.isNaN(opId)) {
      session.flash('error', 'Geçersiz kural ID.')
      return response.redirect('/stock/orderpoints')
    }

    const op = await StockOrderpoint.find(opId)
    if (op) {
      await op.delete()
      session.flash('success', 'Otomatik ikmal kuralı silindi.')
    }
    return response.redirect('/stock/orderpoints')
  }

  /**
   * ⚡ İkmal Motorunu Çalıştır (Run Procurement Scheduler)
   */
  async runReordering({ response, session }: HttpContext) {
    const { default: procurementService } = await import('../services/procurement_service.ts')
    const result = await procurementService.runReorderingScheduler()

    if (result.triggeredCount > 0) {
      const parts: string[] = []
      if (result.createdPurchaseOrders.length > 0) {
        parts.push(`Satın Alma Siparişleri: ${result.createdPurchaseOrders.join(', ')}`)
      }
      if (result.createdManufacturingOrders.length > 0) {
        parts.push(`Üretim Emirleri: ${result.createdManufacturingOrders.join(', ')}`)
      }

      session.flash(
        'success',
        `İkmal motoru başarıyla çalıştırıldı: ${result.triggeredCount} adet kritik ürün tespit edildi. Oluşturulan belgeler: ${parts.join(' | ')}.`
      )
    } else {
      session.flash(
        'info',
        'Tüm ürünlerin sanal stok seviyeleri (Eldeki + Beklenen Gelenler - Çıkışlar) asgari sınırların üzerindedir. Yeni sipariş açılması gerekmedi.'
      )
    }

    return response.redirect('/stock/orderpoints')
  }

  /**
   * 🚚 Dahili Depo Transferleri Listesi (Internal Transfers)
   */
  async transfers({ view, request }: HttpContext) {
    const rawStatus = request.input('status', 'all')
    const statusFilter = isStockTransferStatus(rawStatus) ? rawStatus : 'all'
    const searchQuery = (request.input('q') || '').trim()

    let query = StockTransfer.query()
      .preload('sourceLocation')
      .preload('destLocation')
      .preload('product')
      .orderBy('id', 'desc')

    if (statusFilter !== 'all') {
      query = query.where('status', statusFilter)
    }

    if (searchQuery) {
      query = query.where((q) => {
        q.whereILike('reference', `%${searchQuery}%`).orWhereHas('product', (pq) => {
          pq.whereILike('name', `%${searchQuery}%`)
        })
      })
    }

    const [paginatedTransfers, locations, products] = await Promise.all([
      paginateQuery(query, parsePagination(request)),
      StockLocation.query().orderBy('name', 'asc'),
      ProductTemplate.query()
        .where('status', 'active')
        .where('type', 'storable')
        .orderBy('name', 'asc'),
    ])

    return view.render('stock::transfers', {
      transfers: paginatedTransfers.data,
      pagination: paginatedTransfers.meta,
      locations,
      products,
      statusFilter,
      searchQuery,
      today: new Date().toISOString().split('T')[0],
    })
  }

  /**
   * ➕ Yeni Depo Transfer İrsaliyesi Oluştur
   */
  async storeTransfer({ request, response, session }: HttpContext) {
    const rawSourceId = Number(request.input('source_location_id'))
    const rawDestId = Number(request.input('dest_location_id'))
    const rawProductId = Number(request.input('product_id'))
    const quantity = Math.max(1, Number(request.input('quantity')) || 1)
    const scheduledDate = request.input('scheduled_date') || new Date().toISOString().split('T')[0]
    const notes = (request.input('notes') || '').trim() || null

    if (
      !rawSourceId ||
      Number.isNaN(rawSourceId) ||
      !rawDestId ||
      Number.isNaN(rawDestId) ||
      !rawProductId ||
      Number.isNaN(rawProductId) ||
      quantity <= 0
    ) {
      session.flash('error', 'Lütfen çıkış deposu, hedef depo, ürün ve geçerli bir miktar seçiniz.')
      return response.redirect().back()
    }

    if (rawSourceId === rawDestId) {
      session.flash('error', 'Çıkış ve hedef depo lokasyonu aynı olamaz.')
      return response.redirect().back()
    }

    const ref = await generateSequence(StockTransfer, {
      prefix: DEFAULT_STOCK_CONFIG.transferPrefix,
      year: new Date().getFullYear(),
      padding: 4,
      column: 'reference',
    })

    const transfer = await StockTransfer.create({
      reference: ref,
      sourceLocationId: rawSourceId,
      destLocationId: rawDestId,
      productId: rawProductId,
      quantity,
      status: 'ready',
      scheduledDate,
      notes,
    })

    await audit.log({
      module: 'stock',
      action: 'Depo Transfer Talebi Oluşturuldu',
      summary: `[${transfer.reference}] dahili transfer irsaliyesi açıldı (${quantity} adet).`,
      entityType: 'stock_transfer',
      entityId: transfer.id,
    })

    session.flash(
      'success',
      `[${transfer.reference}] transfer irsaliyesi oluşturuldu ve transfere hazır duruma getirildi.`
    )
    return response.redirect('/stock/transfers')
  }

  /**
   * ✅ Transferi Onayla & Fiziksel Olarak Tamamla (Validate & Done + Odoo-Grade Backorder)
   */
  async validateTransfer({ params, request, response, session }: HttpContext) {
    const transferId = Number(params.id)
    if (!transferId || Number.isNaN(transferId)) {
      session.flash('error', 'Geçersiz transfer ID.')
      return response.redirect().back()
    }

    const transfer = await StockTransfer.query()
      .where('id', transferId)
      .preload('product')
      .preload('sourceLocation')
      .preload('destLocation')
      .first()

    if (!transfer || transfer.status === 'done') {
      session.flash('error', 'Transfer bulunamadı veya zaten tamamlanmış.')
      return response.redirect().back()
    }

    const totalQty = Number(transfer.quantity)
    const rawDelivered = request.input('delivered_qty') ?? request.input('quantity')
    const deliveredQty =
      rawDelivered !== undefined &&
      rawDelivered !== null &&
      !Number.isNaN(Number(rawDelivered)) &&
      Number(rawDelivered) > 0
        ? Math.min(totalQty, Number(rawDelivered))
        : totalQty

    const remainingQty = totalQty - deliveredQty
    const today = new Date().toISOString().split('T')[0]

    // 1. Gerçek teslim edilen miktar için StockMove kaydı oluştur
    await stockService.recordMove({
      reference: transfer.reference,
      productId: transfer.productId,
      productName: transfer.product ? transfer.product.name : 'Ürün',
      sourceLocationId: transfer.sourceLocationId,
      destinationLocationId: transfer.destLocationId,
      quantity: deliveredQty,
      lotId: transfer.lotId,
      status: 'done',
    })

    transfer.quantity = deliveredQty
    transfer.status = 'done'
    transfer.doneDate = today
    await transfer.save()

    // 🔗 Çok Kademeli Rotalar (Multi-Step Routes): Sıradaki transferi 'ready' durumuna geçir
    if (transfer.nextTransferId) {
      const nextTrf = await StockTransfer.find(transfer.nextTransferId)
      if (nextTrf && nextTrf.status === 'waiting') {
        nextTrf.status = 'ready'
        await nextTrf.save()
      }
    }
    const childTransfers = await StockTransfer.query()
      .where('parentTransferId', transfer.id)
      .where('status', 'waiting')
    for (const child of childTransfers) {
      child.status = 'ready'
      await child.save()
    }

    // 2. Kalan miktar varsa Odoo tarzı otomatik Backorder (Kalan Transfer) oluştur
    let backorder: StockTransfer | null = null
    if (remainingQty > 0) {
      const backorderRef = `${transfer.reference}-BO`
      backorder = await StockTransfer.create({
        reference: backorderRef,
        backorderId: transfer.id,
        sourceLocationId: transfer.sourceLocationId,
        destLocationId: transfer.destLocationId,
        productId: transfer.productId,
        quantity: remainingQty,
        lotId: transfer.lotId,
        status: 'ready',
        scheduledDate: transfer.scheduledDate,
        notes: `[Otomatik Backorder] [${transfer.reference}] transferinden kalan ${remainingQty} adet bakiye.`,
      })

      await audit.log({
        module: 'stock',
        action: 'Kısmi Sevkiyat Backorder Oluşturuldu',
        summary: `[${transfer.reference}] kısmi (${deliveredQty}/${totalQty}) tamamlandı, kalan ${remainingQty} adet için [${backorder.reference}] açıldı.`,
        entityType: 'stock_transfer',
        entityId: backorder.id,
      })
    }

    await audit.log({
      module: 'stock',
      action: 'Depo Transferi Tamamlandı',
      summary: `[${transfer.reference}] ${deliveredQty} adet "${transfer.product?.name}" [${transfer.sourceLocation?.name}] ➔ [${transfer.destLocation?.name}] deposuna taşındı.`,
      entityType: 'stock_transfer',
      entityId: transfer.id,
    })

    if (backorder) {
      session.flash(
        'success',
        `[${transfer.reference}] kısmi olarak (${deliveredQty} adet) tamamlandı. Kalan ${remainingQty} adet için otomatik olarak [${backorder.reference}] Backorder transferi oluşturuldu.`
      )
    } else {
      session.flash(
        'success',
        `[${transfer.reference}] transfer işlemi (${deliveredQty} adet) başarıyla tamamlandı ve stok bakiyeleri güncellendi!`
      )
    }

    return response.redirect('/stock/transfers')
  }

  /**
   * ❌ Transferi İptal Et
   */
  async cancelTransfer({ params, response, session }: HttpContext) {
    const transferId = Number(params.id)
    if (!transferId || Number.isNaN(transferId)) {
      session.flash('error', 'Geçersiz transfer ID.')
      return response.redirect('/stock/transfers')
    }

    const transfer = await StockTransfer.find(transferId)
    if (transfer && transfer.status !== 'done') {
      transfer.status = 'cancelled'
      await transfer.save()
      session.flash('warning', `[${transfer.reference}] transferi iptal edildi.`)
    }
    return response.redirect('/stock/transfers')
  }
}

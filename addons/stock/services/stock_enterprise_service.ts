import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import ProductTemplate from '../../product/models/product_template.ts'
import StockLocation from '../models/stock_location.ts'
import StockQuant from '../models/stock_quant.ts'
import StockLot from '../models/stock_lot.ts'
import StockScrap from '../models/stock_scrap.ts'
import StockValuationLayer from '../models/stock_valuation_layer.ts'
import StockSetting from '../models/stock_setting.ts'
import stockService from './stock_service.ts'
import {
  StockValuationEngine,
  type ValuationItemInput,
  type ValuationSummary,
} from '../domain/stock_valuation_engine.ts'

export default class StockEnterpriseService {
  async getOrCreateSettings(companyId: number): Promise<StockSetting> {
    const cid = companyId || 1
    let setting = await StockSetting.query().where('company_id', cid).first()
    if (!setting) {
      setting = await StockSetting.create({
        companyId: cid,
        valuationMethod: 'avco',
        allowNegativeStock: false,
        autoConfirmMovements: false,
        autoReserveOnSale: true,
        trackLots: true,
        trackExpiration: true,
        alertDaysBeforeExpiry: 30,
        cycleCountTolerancePct: 2.0,
        inboundSteps: 1,
        outboundSteps: 1,
        defaultLocation: 'Ana Depo / Stok',
      })
    }
    return setting
  }

  async updateSettings(companyId: number, input: Record<string, any>): Promise<StockSetting> {
    const setting = await this.getOrCreateSettings(companyId)
    const toBool = (v: any) => v === true || v === 'true' || v === 'on' || v === '1' || v === 1

    const method = String(input.valuation_method || setting.valuationMethod)
    if (method === 'avco' || method === 'fifo' || method === 'standard') {
      setting.valuationMethod = method
    }

    if (input.tab === 'operations' || !input.tab) {
      setting.allowNegativeStock = toBool(input.allow_negative_stock)
      setting.autoConfirmMovements = toBool(input.auto_confirm_movements)
      setting.autoReserveOnSale = toBool(input.auto_reserve_on_sale)
      setting.inboundSteps = Math.max(1, Math.min(2, Number(input.inbound_steps || 1)))
      setting.outboundSteps = Math.max(1, Math.min(3, Number(input.outbound_steps || 1)))
      setting.cycleCountTolerancePct = Math.max(
        0,
        Math.min(100, Number(input.cycle_count_tolerance_pct ?? setting.cycleCountTolerancePct))
      )
    }

    if (input.tab === 'traceability' || !input.tab) {
      setting.trackLots = toBool(input.track_lots)
      setting.trackExpiration = toBool(input.track_expiration)
      setting.alertDaysBeforeExpiry = Math.max(
        1,
        Math.min(365, Number(input.alert_days_before_expiry || 30))
      )
    }

    if (input.tab === 'warehouses' || !input.tab) {
      if (input.default_location) {
        setting.defaultLocation = String(input.default_location).trim().slice(0, 120)
      }
    }

    await setting.save()
    return setting
  }

  async getQuantsWorkspace(companyId: number, tab = 'all', locationId?: number) {
    const locations = await StockLocation.query()
      .where('active', true)
      .orderBy('usage', 'asc')
      .orderBy('name', 'asc')

    const quantsQuery = StockQuant.query()
      .preload('product', (q) => q.preload('category'))
      .preload('location')
      .preload('lot')
      .orderBy('id', 'desc')

    if (companyId) {
      quantsQuery.where('company_id', companyId)
    }
    if (locationId) {
      quantsQuery.where('location_id', locationId)
    }

    const rawQuants = await quantsQuery

    // Build unified rows: if stock_quants has rows use them; otherwise synthesize live view from product_templates
    let rows: Array<{
      id: number
      productId: number
      productName: string
      sku: string
      categoryName: string
      locationName: string
      lotName: string | null
      onHand: number
      reserved: number
      available: number
      unitCost: number
      totalValue: number
      status: 'ok' | 'low' | 'out' | 'reserved'
    }> = []

    if (rawQuants.length > 0) {
      rows = rawQuants.map((q) => {
        const onHand = Number(q.quantity || 0)
        const reserved = Number(q.reservedQuantity || 0)
        const available = Math.max(0, onHand - reserved)
        const unitCost = Number(q.product?.cost || 0)
        const status = onHand <= 0 ? 'out' : onHand <= 5 ? 'low' : reserved > 0 ? 'reserved' : 'ok'
        return {
          id: q.id,
          productId: q.productId,
          productName: q.product?.name || `Ürün #${q.productId}`,
          sku: q.product?.internalRef || '—',
          categoryName: q.product?.category?.name || 'Genel',
          locationName: q.location?.completeName || q.location?.name || 'Ana Depo',
          lotName: q.lot?.name || null,
          onHand,
          reserved,
          available,
          unitCost,
          totalValue: Math.max(0, onHand) * unitCost,
          status,
        }
      })
    } else {
      const [products, onHandMap] = await Promise.all([
        ProductTemplate.query()
          .where('type', 'storable')
          .preload('category')
          .orderBy('name', 'asc'),
        stockService.getStockOnHandMap(),
      ])

      rows = products.map((p) => {
        const onHand = Number(onHandMap.get(p.id) || 0)
        const reserved = 0
        const available = Math.max(0, onHand)
        const unitCost = Number(p.cost || 0)
        const status = onHand <= 0 ? 'out' : onHand <= 5 ? 'low' : 'ok'
        return {
          id: p.id,
          productId: p.id,
          productName: p.name,
          sku: p.internalRef || '—',
          categoryName: p.category?.name || 'Genel',
          locationName: 'Ana Depo / Stok',
          lotName: null,
          onHand,
          reserved,
          available,
          unitCost,
          totalValue: Math.max(0, onHand) * unitCost,
          status,
        }
      })
    }

    const summary = {
      totalSkus: rows.length,
      totalOnHand: rows.reduce((s, r) => s + Math.max(0, r.onHand), 0),
      totalReserved: rows.reduce((s, r) => s + Math.max(0, r.reserved), 0),
      totalAvailable: rows.reduce((s, r) => s + Math.max(0, r.available), 0),
      totalValue: rows.reduce((s, r) => s + r.totalValue, 0),
      lowOrOutCount: rows.filter((r) => r.status === 'low' || r.status === 'out').length,
      reservedCount: rows.filter((r) => r.reserved > 0).length,
    }

    const filtered = rows.filter((r) => {
      if (tab === 'reserved') return r.reserved > 0
      if (tab === 'low') return r.status === 'low' || r.status === 'out'
      if (tab === 'available') return r.available > 0
      return true
    })

    return { rows: filtered, summary, locations }
  }

  async listScraps(companyId: number, statusFilter = 'all') {
    const query = StockScrap.query()
      .preload('product')
      .preload('location')
      .preload('lot')
      .orderBy('id', 'desc')

    if (companyId) {
      query.where((q) => q.where('company_id', companyId).orWhereNull('company_id'))
    }

    const allScraps = await query
    const filtered =
      statusFilter === 'all' ? allScraps : allScraps.filter((s) => s.status === statusFilter)

    const summary = {
      totalCount: allScraps.length,
      draftCount: allScraps.filter((s) => s.status === 'draft').length,
      validatedCount: allScraps.filter((s) => s.status === 'validated').length,
      totalLoss: allScraps
        .filter((s) => s.status === 'validated')
        .reduce((sum, s) => sum + Number(s.totalLoss || 0), 0),
    }

    const [products, locations, lots] = await Promise.all([
      ProductTemplate.query().where('type', 'storable').orderBy('name', 'asc'),
      StockLocation.query().where('active', true).orderBy('name', 'asc'),
      StockLot.query().orderBy('id', 'desc').limit(100),
    ])

    return { scraps: filtered, summary, products, locations, lots }
  }

  async createScrap(payload: {
    companyId: number
    productId: number
    locationId: number | null
    lotId: number | null
    qty: number
    reasonCode: string
    notes: string | null
  }): Promise<StockScrap> {
    const product = await ProductTemplate.findOrFail(payload.productId)
    const qty = Math.max(0.001, Number(payload.qty || 1))
    const unitCost = Number(product.cost || 0)
    const totalLoss = Number((qty * unitCost).toFixed(2))
    const ref = `SCR-${DateTime.now().toFormat('yyyyMMdd')}-${Math.floor(100 + Math.random() * 900)}`

    return StockScrap.create({
      ref,
      companyId: payload.companyId || 1,
      productId: product.id,
      locationId: payload.locationId,
      lotId: payload.lotId,
      qty,
      unitCost,
      totalLoss,
      reasonCode: payload.reasonCode || 'damaged',
      status: 'draft',
      notes: payload.notes,
    })
  }

  async validateScrap(scrapId: number, validatorName: string): Promise<StockScrap> {
    const scrap = await StockScrap.findOrFail(scrapId)
    if (scrap.status === 'validated') return scrap

    const product = await ProductTemplate.findOrFail(scrap.productId)

    // Record real double-entry outbound movement via core stockService
    const sysLocs = await stockService.getSystemLocations()
    const move = await stockService.recordMove({
      reference: scrap.ref,
      productId: scrap.productId,
      productName: product.name,
      sourceLocationId: scrap.locationId || sysLocs.internal.id,
      destinationLocationId: scrap.scrapLocationId || sysLocs.adjustment.id,
      quantity: Number(scrap.qty),
      lotId: scrap.lotId,
      status: 'done',
    })

    // Record valuation layer deduction
    await StockValuationLayer.create({
      companyId: scrap.companyId || 1,
      productId: product.id,
      stockMoveId: move.id,
      qty: -Math.abs(Number(scrap.qty)),
      remainingQty: 0,
      unitCost: Number(scrap.unitCost || product.cost || 0),
      value: -Math.abs(Number(scrap.totalLoss || 0)),
      method: 'avco',
      description: `Hurda / Fire: ${scrap.ref}`,
    })

    scrap.status = 'validated'
    scrap.validatedBy = validatorName
    scrap.validatedAt = DateTime.now()
    await scrap.save()

    return scrap
  }

  async getValuationWorkspace(
    companyId: number,
    abcFilter = 'all'
  ): Promise<{
    valuation: ValuationSummary
    filteredItems: ValuationSummary['items']
    layers: StockValuationLayer[]
    settings: StockSetting
  }> {
    const settings = await this.getOrCreateSettings(companyId)
    const [products, onHandMap] = await Promise.all([
      ProductTemplate.query().where('type', 'storable').preload('category').orderBy('name', 'asc'),
      stockService.getStockOnHandMap(),
    ])

    // Latest move date per product for dead-stock detection
    const latestMovesRaw = await db
      .from('stock_moves')
      .select('product_id')
      .max('created_at as last_move_at')
      .groupBy('product_id')

    const lastMoveMap = new Map<number, number | null>()
    const now = DateTime.now()
    for (const row of latestMovesRaw) {
      if (row.last_move_at) {
        const dt = DateTime.fromJSDate(new Date(row.last_move_at))
        const diffDays = dt.isValid ? Math.floor(now.diff(dt, 'days').days) : null
        lastMoveMap.set(Number(row.product_id), diffDays)
      }
    }

    // Reserved qty per product from stock_quants
    const reservedRaw = await db
      .from('stock_quants')
      .select('product_id')
      .sum('reserved_quantity as total_reserved')
      .groupBy('product_id')

    const reservedMap = new Map<number, number>()
    for (const r of reservedRaw) {
      reservedMap.set(Number(r.product_id), Number(r.total_reserved || 0))
    }

    const inputs: ValuationItemInput[] = products.map((p) => ({
      productId: p.id,
      productName: p.name,
      sku: p.internalRef || '—',
      categoryName: p.category?.name || 'Genel',
      onHandQty: Number(onHandMap.get(p.id) || 0),
      reservedQty: reservedMap.get(p.id) || 0,
      unitCost: Number(p.cost || 0),
      salePrice: Number(p.price || 0),
      lastMoveDaysAgo: lastMoveMap.has(p.id) ? (lastMoveMap.get(p.id) ?? null) : null,
    }))

    const valuation = StockValuationEngine.evaluate(inputs, 90)
    const filteredItems = valuation.items.filter((i) => {
      if (abcFilter === 'A' || abcFilter === 'B' || abcFilter === 'C') {
        return i.abcClass === abcFilter
      }
      if (abcFilter === 'dead') return i.isDeadStock
      return true
    })

    const layers = await StockValuationLayer.query()
      .preload('product')
      .orderBy('id', 'desc')
      .limit(40)

    return { valuation, filteredItems, layers, settings }
  }
}

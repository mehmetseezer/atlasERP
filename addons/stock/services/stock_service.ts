import db from '@adonisjs/lucid/services/db'
import StockMove from '../models/stock_move.ts'
import StockLocation from '../models/stock_location.ts'
import ProductTemplate from '../../product/models/product_template.ts'

export interface InventoryValuation {
  totalValue: number
  lowStockCount: number
  totalItems: number
}

export interface StockOperationSummary {
  receiptsCount: number
  receiptsQty: number
  deliveriesCount: number
  deliveriesQty: number
  transfersCount: number
  transfersQty: number
}

export interface SystemLocations {
  internal: StockLocation
  customer: StockLocation
  supplier: StockLocation
  adjustment: StockLocation
}

/**
 * 📦 StockService — Kurumsal Stok & Envanter İş Mantığı Servisi (Odoo Envanter Standardı)
 * Tek Veri Kaynağı (Single Source of Truth) ve Yüksek Performanslı SQL Agregasyonları
 */
export class StockService {
  /**
   * 🏢 Sistem Varsayılan Depo Lokasyonlarını dinamik olarak çözümler (Hardcoded ID riskini önler)
   */
  async getSystemLocations(): Promise<SystemLocations> {
    let internal = await StockLocation.query().where('type', 'internal').where('active', true).first()
    if (!internal) {
      internal = await StockLocation.firstOrCreate(
        { code: 'WH-MAIN' },
        { name: 'Ana Depo (Merkez)', code: 'WH-MAIN', type: 'internal', active: true }
      )
    }

    let customer = await StockLocation.query().where('type', 'customer').where('active', true).first()
    if (!customer) {
      customer = await StockLocation.firstOrCreate(
        { code: 'CUSTOMER-OUT' },
        { name: 'Müşteri Lokasyonu', code: 'CUSTOMER-OUT', type: 'customer', active: true }
      )
    }

    let supplier = await StockLocation.query().where('type', 'supplier').where('active', true).first()
    if (!supplier) {
      supplier = await StockLocation.firstOrCreate(
        { code: 'SUPPLIER-IN' },
        { name: 'Tedarikçi Giriş Lokasyonu', code: 'SUPPLIER-IN', type: 'supplier', active: true }
      )
    }

    let adjustment = await StockLocation.query().where('type', 'transit').where('active', true).first()
    if (!adjustment) {
      adjustment = supplier // Fallback to supplier/external location if no specific transit location
    }

    return { internal, customer, supplier, adjustment }
  }

  /**
   * ⚡ Tüm dahili depo ID'lerini döner
   */
  private async getInternalLocationIds(): Promise<number[]> {
    const locations = await StockLocation.query().where('type', 'internal').where('active', true)
    const ids = locations.map((loc) => Number(loc.id))
    if (ids.length === 0) {
      const fallback = (await this.getSystemLocations()).internal
      return [Number(fallback.id)]
    }
    return ids
  }

  /**
   * ⚡ Tüm ürünler için eldeki net stok miktarını yüksek performanslı SQL agregasyonu ile hesaplar.
   * Bellek tüketimini (In-Memory Heap Overload) önler.
   */
  async getStockOnHandMap(): Promise<Map<number, number>> {
    const internalIds = await this.getInternalLocationIds()
    const idListStr = internalIds.join(',')

    const result = await db.rawQuery(`
      SELECT 
        product_id,
        COALESCE(SUM(
          CASE 
            WHEN destination_location_id IN (${idListStr}) AND source_location_id NOT IN (${idListStr}) THEN quantity
            WHEN source_location_id IN (${idListStr}) AND destination_location_id NOT IN (${idListStr}) THEN -quantity
            ELSE 0
          END
        ), 0) AS on_hand
      FROM stock_moves
      WHERE status = 'done'
      GROUP BY product_id
    `)

    const rows = (Array.isArray(result) ? result : (result.rows || [])) as Array<{
      product_id: number | string
      on_hand: number | string
    }>

    const stockMap = new Map<number, number>()
    for (const row of rows) {
      const pId = Number(row.product_id)
      const qty = Number(row.on_hand) || 0
      if (!isNaN(pId)) {
        stockMap.set(pId, qty)
      }
    }

    return stockMap
  }

  /**
   * ⚡ Tek bir ürünün anlık eldeki stok miktarını tek bir SQL sorgusuyla döner
   */
  async getProductStock(productId: number): Promise<number> {
    const cleanId = Number(productId)
    if (!cleanId || isNaN(cleanId)) return 0

    const internalIds = await this.getInternalLocationIds()
    const idListStr = internalIds.join(',')

    const result = await db.rawQuery(`
      SELECT 
        COALESCE(SUM(
          CASE 
            WHEN destination_location_id IN (${idListStr}) AND source_location_id NOT IN (${idListStr}) THEN quantity
            WHEN source_location_id IN (${idListStr}) AND destination_location_id NOT IN (${idListStr}) THEN -quantity
            ELSE 0
          END
        ), 0) AS on_hand
      FROM stock_moves
      WHERE status = 'done' AND product_id = ?
    `, [cleanId])

    const rows = (Array.isArray(result) ? result : (result.rows || [])) as Array<{ on_hand: number | string }>
    if (rows.length > 0 && rows[0]?.on_hand != null) {
      return Number(rows[0].on_hand) || 0
    }
    return 0
  }

  /**
   * 📊 Toplam stok envanter maliyet ve değerleme analizini hesaplar
   */
  async getInventoryValuation(): Promise<InventoryValuation> {
    const products = await ProductTemplate.query().where('status', 'active')
    const stockMap = await this.getStockOnHandMap()

    let totalValue = 0
    let lowStockCount = 0
    let totalItems = 0

    for (const product of products) {
      if (product.type === 'service') continue

      const qty = stockMap.get(product.id) || 0
      totalItems += qty
      totalValue += qty * Number(product.cost || product.price || 0)

      if (qty <= 3) {
        lowStockCount++
      }
    }

    return {
      totalValue,
      lowStockCount,
      totalItems,
    }
  }

  /**
   * 📊 Odoo Tarzı Operasyonel Giriş / Çıkış / Transfer Özet Analizi (Optimize SQL)
   */
  async getOperationSummary(): Promise<StockOperationSummary> {
    const result = await db.rawQuery(`
      SELECT 
        COUNT(CASE WHEN reference LIKE 'WH/IN%' OR reference LIKE 'INIT%' THEN 1 END) AS receipts_count,
        COALESCE(SUM(CASE WHEN reference LIKE 'WH/IN%' OR reference LIKE 'INIT%' THEN quantity ELSE 0 END), 0) AS receipts_qty,
        COUNT(CASE WHEN reference LIKE 'WH/OUT%' THEN 1 END) AS deliveries_count,
        COALESCE(SUM(CASE WHEN reference LIKE 'WH/OUT%' THEN quantity ELSE 0 END), 0) AS deliveries_qty,
        COUNT(CASE WHEN reference LIKE 'WH/INT%' THEN 1 END) AS transfers_count,
        COALESCE(SUM(CASE WHEN reference LIKE 'WH/INT%' THEN quantity ELSE 0 END), 0) AS transfers_qty
      FROM stock_moves
      WHERE status = 'done'
    `)

    const rows = (Array.isArray(result) ? result : (result.rows || [])) as Array<{
      receipts_count: number | string
      receipts_qty: number | string
      deliveries_count: number | string
      deliveries_qty: number | string
      transfers_count: number | string
      transfers_qty: number | string
    }>

    const row = rows[0] || {
      receipts_count: 0,
      receipts_qty: 0,
      deliveries_count: 0,
      deliveries_qty: 0,
      transfers_count: 0,
      transfers_qty: 0,
    }

    return {
      receiptsCount: Number(row.receipts_count) || 0,
      receiptsQty: Number(row.receipts_qty) || 0,
      deliveriesCount: Number(row.deliveries_count) || 0,
      deliveriesQty: Number(row.deliveries_qty) || 0,
      transfersCount: Number(row.transfers_count) || 0,
      transfersQty: Number(row.transfers_qty) || 0,
    }
  }

  /**
   * ✍️ Yeni bir stok hareketi kaydeder
   */
  async recordMove(data: {
    reference: string
    productId: number
    productName: string
    sourceLocationId: number
    destinationLocationId: number
    quantity: number
    status?: 'draft' | 'pending' | 'done' | 'cancelled'
  }): Promise<StockMove> {
    return await StockMove.create({
      reference: data.reference,
      productId: data.productId,
      productName: data.productName,
      sourceLocationId: data.sourceLocationId,
      destinationLocationId: data.destinationLocationId,
      quantity: data.quantity,
      status: data.status || 'done',
    })
  }
}

export default new StockService()

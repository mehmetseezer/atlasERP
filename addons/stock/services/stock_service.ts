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

/**
 * 📦 StockService — Stok & Envanter İş Mantığı Servisi (Odoo Envanter Standardı)
 * Tek Veri Kaynağı (Single Source of Truth) prensibiyle tüm stok hesaplamalarını yönetir.
 */
export class StockService {
  /**
   * Tüm ürünler için eldeki net stok miktarını (Dahili Depo Girişleri - Çıkışları) hesaplar
   */
  async getStockOnHandMap(): Promise<Map<number, number>> {
    const [moves, locations] = await Promise.all([
      StockMove.query().where('status', 'done'),
      StockLocation.all(),
    ])

    // Dahili (şirket içi) depo ID'lerini belirle
    const internalLocationIds = new Set<number>()
    for (const loc of locations) {
      if (loc.type === 'internal' || loc.id === 1) {
        internalLocationIds.add(Number(loc.id))
      }
    }
    // Güvenlik için en azından ID 1'i dahili say
    if (internalLocationIds.size === 0) {
      internalLocationIds.add(1)
    }

    const stockMap = new Map<number, number>()

    for (const move of moves) {
      const prodId = Number(move.productId || (move as any).product_id || (move as any).$attributes?.product_id || (move as any).$attributes?.productId)
      const qty = Number(move.quantity) || 0
      const destId = Number(move.destinationLocationId || (move as any).destination_location_id || (move as any).$attributes?.destination_location_id || (move as any).$attributes?.destinationLocationId)
      const srcId = Number(move.sourceLocationId || (move as any).source_location_id || (move as any).$attributes?.source_location_id || (move as any).$attributes?.sourceLocationId)

      if (!prodId || isNaN(prodId) || qty <= 0) continue

      const isDestInternal = internalLocationIds.has(destId)
      const isSrcInternal = internalLocationIds.has(srcId)

      const current = stockMap.get(prodId) || 0

      // Dahili depoya giriş (Tedarikçiden veya dışarıdan geliyorsa net stok artar)
      if (isDestInternal && !isSrcInternal) {
        stockMap.set(prodId, current + qty)
      }
      // Dahili depodan çıkış (Müşteriye veya dışarıya gidiyorsa net stok azalır)
      else if (isSrcInternal && !isDestInternal) {
        stockMap.set(prodId, current - qty)
      }
      // İki dahili depo arası transfer ise (WH/INT), toplam şirket stoğu değişmez
    }

    return stockMap
  }

  /**
   * Tek bir ürünün anlık eldeki stok miktarını döner
   */
  async getProductStock(productId: number): Promise<number> {
    const stockMap = await this.getStockOnHandMap()
    return stockMap.get(Number(productId)) || 0
  }

  /**
   * Toplam stok envanter maliyet ve değerleme analizini hesaplar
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
   * 📊 Odoo Tarzı Operasyonel Giriş / Çıkış / Transfer Özet Analizi
   */
  async getOperationSummary(): Promise<StockOperationSummary> {
    const moves = await StockMove.query().where('status', 'done')

    let receiptsCount = 0
    let receiptsQty = 0
    let deliveriesCount = 0
    let deliveriesQty = 0
    let transfersCount = 0
    let transfersQty = 0

    for (const m of moves) {
      const ref = (m.reference || '').toUpperCase()
      const qty = Number(m.quantity) || 0

      if (ref.startsWith('WH/IN') || ref.startsWith('INIT')) {
        receiptsCount++
        receiptsQty += qty
      } else if (ref.startsWith('WH/OUT')) {
        deliveriesCount++
        deliveriesQty += qty
      } else if (ref.startsWith('WH/INT')) {
        transfersCount++
        transfersQty += qty
      }
    }

    return {
      receiptsCount,
      receiptsQty,
      deliveriesCount,
      deliveriesQty,
      transfersCount,
      transfersQty,
    }
  }

  /**
   * Yeni bir stok hareketi kaydeder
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

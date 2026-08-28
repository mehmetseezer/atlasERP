import StockMove from '../models/stock_move.ts'
import ProductTemplate from '../../product/models/product_template.ts'

export interface InventoryValuation {
  totalValue: number
  lowStockCount: number
  totalItems: number
}

/**
 * 📦 StockService — Stok & Envanter İş Mantığı Servisi
 * Tek Veri Kaynağı (Single Source of Truth) prensibiyle tüm stok hesaplamalarını yönetir.
 */
export class StockService {
  /**
   * Tüm ürünler için eldeki net stok miktarını (Depo Girişleri - Depo Çıkışları) hesaplar
   */
  async getStockOnHandMap(): Promise<Map<number, number>> {
    const moves = await StockMove.query().where('status', 'done')
    const stockMap = new Map<number, number>()

    for (const move of moves) {
      const current = stockMap.get(move.productId) || 0

      // Location 1 = Ana Depo (Dahili)
      if (move.destinationLocationId === 1) {
        stockMap.set(move.productId, current + move.quantity)
      } else if (move.sourceLocationId === 1) {
        stockMap.set(move.productId, current - move.quantity)
      }
    }

    return stockMap
  }

  /**
   * Tek bir ürünün anlık eldeki stok miktarını döner
   */
  async getProductStock(productId: number): Promise<number> {
    const stockMap = await this.getStockOnHandMap()
    return stockMap.get(productId) || 0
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
      const qty = stockMap.get(product.id) || 0
      totalItems += qty
      totalValue += qty * Number(product.price || 0)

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

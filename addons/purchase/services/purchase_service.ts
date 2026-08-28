import PurchaseOrder from '../models/purchase_order.ts'

export interface ValidatedPurchaseLine {
  productId: number
  productName: string
  qty: number
  unitPrice: number
  subtotal: number
}

export interface PurchaseStats {
  totalSpend: number
  totalOrders: number
  draftOrders: number
  confirmedOrders: number
}

/**
 * 🛒 PurchaseService — Satın Alma & Tedarik İş Mantığı Servisi
 */
export class PurchaseService {
  /**
   * Sıralı ve kurumsal referans numarası üretir (Örn: PO-2026-0001)
   */
  async generateOrderReference(): Promise<string> {
    const currentYear = new Date().getFullYear()
    const lastOrder = await PurchaseOrder.query()
      .whereILike('ref', `PO-${currentYear}-%`)
      .orderBy('id', 'desc')
      .first()

    let nextNumber = 1
    if (lastOrder) {
      const parts = lastOrder.ref.split('-')
      const lastSeq = Number.parseInt(parts[2], 10)
      if (!Number.isNaN(lastSeq)) {
        nextNumber = lastSeq + 1
      }
    }

    return `PO-${currentYear}-${String(nextNumber).padStart(4, '0')}`
  }

  /**
   * Satın alma ve harcama KPI istatistiklerini hesaplar
   */
  async calculateStats(): Promise<PurchaseStats> {
    const allOrders = await PurchaseOrder.query()

    const totalSpend = allOrders
      .filter((o) => o.status === 'confirmed')
      .reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0)

    const draftOrders = allOrders.filter((o) => o.status === 'draft').length
    const confirmedOrders = allOrders.filter((o) => o.status === 'confirmed').length

    return {
      totalSpend,
      totalOrders: allOrders.length,
      draftOrders,
      confirmedOrders,
    }
  }
}

export const purchaseService = new PurchaseService()
export default purchaseService

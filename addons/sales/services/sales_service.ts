import SalesOrder from '../models/sales_order.ts'

export interface OrderStats {
  draft: number
  confirmed: number
  totalRevenue: number
}

export interface ValidatedOrderLine {
  productId: number
  productName: string
  qty: number
  unitPrice: number
  subtotal: number
}

/**
 * 💼 SalesService — Satış & Sipariş İş Mantığı Servisi
 */
export class SalesService {
  /**
   * Otomatik sıralı sipariş seri numarası üretir (SO-YYYY-XXXX)
   */
  async generateOrderReference(year = new Date().getFullYear()): Promise<string> {
    const latestOrder = await SalesOrder.query().orderBy('id', 'desc').first()
    const nextSequence = (latestOrder ? latestOrder.id + 1 : 1).toString().padStart(4, '0')
    return `SO-${year}-${nextSequence}`
  }

  /**
   * Satış KPI istatistiklerini hesaplar
   */
  async calculateStats(): Promise<OrderStats> {
    const allOrders = await SalesOrder.all()

    const draft = allOrders.filter((o) => o.status === 'draft').length
    const confirmedOrders = allOrders.filter((o) => o.status === 'confirmed' || o.status === 'done')
    const confirmed = confirmedOrders.length
    const totalRevenue = confirmedOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0)

    return { draft, confirmed, totalRevenue }
  }
}

export default new SalesService()

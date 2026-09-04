import SalesOrder from '../models/sales_order.ts'
import db from '@adonisjs/lucid/services/db'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { roundMoney } from '../../../app/utils/money.ts'
import { DEFAULT_SALES_CONFIG } from '../constants.ts'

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
    return generateSequence(SalesOrder, {
      prefix: DEFAULT_SALES_CONFIG.orderPrefix,
      year,
      padding: 4,
    })
  }

  /**
   * Satış KPI istatistiklerini doğrudan SQL toplamları ile hesaplar (O(1) Memory & High Performance)
   */
  async calculateStats(): Promise<OrderStats> {
    const result = await db.rawQuery(`
      SELECT 
        COUNT(CASE WHEN status = 'draft' THEN 1 END) as draft,
        COUNT(CASE WHEN status IN ('confirmed', 'done') THEN 1 END) as confirmed,
        COALESCE(SUM(CASE WHEN status IN ('confirmed', 'done') THEN total_amount ELSE 0 END), 0) as totalRevenue
      FROM sales_orders
    `)

    const row = Array.isArray(result) ? result[0] : result.rows?.[0]

    return {
      draft: Number(row?.draft ?? 0),
      confirmed: Number(row?.confirmed ?? 0),
      totalRevenue: roundMoney(Number(row?.totalRevenue ?? 0)),
    }
  }
}

export const salesService = new SalesService()
export default salesService

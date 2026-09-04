import PurchaseOrder from '../models/purchase_order.ts'
import db from '@adonisjs/lucid/services/db'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { roundMoney } from '../../../app/utils/money.ts'
import { DEFAULT_PURCHASE_CONFIG } from '../constants.ts'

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
  async generateOrderReference(year = new Date().getFullYear()): Promise<string> {
    return generateSequence(PurchaseOrder, {
      prefix: DEFAULT_PURCHASE_CONFIG.orderPrefix,
      year,
      padding: 4,
    })
  }

  /**
   * Satın alma ve harcama KPI istatistiklerini doğrudan SQL aggregate ile hesaplar
   */
  async calculateStats(): Promise<PurchaseStats> {
    const result = await db.rawQuery(`
      SELECT 
        COUNT(*) as totalOrders,
        COUNT(CASE WHEN status = 'draft' THEN 1 END) as draftOrders,
        COUNT(CASE WHEN status = 'confirmed' THEN 1 END) as confirmedOrders,
        COALESCE(SUM(CASE WHEN status = 'confirmed' THEN total_amount ELSE 0 END), 0) as totalSpend
      FROM purchase_orders
    `)

    const row = Array.isArray(result) ? result[0] : result.rows?.[0]

    return {
      totalOrders: Number(row?.totalOrders ?? 0),
      draftOrders: Number(row?.draftOrders ?? 0),
      confirmedOrders: Number(row?.confirmedOrders ?? 0),
      totalSpend: roundMoney(Number(row?.totalSpend ?? 0)),
    }
  }
}

export const purchaseService = new PurchaseService()
export default purchaseService

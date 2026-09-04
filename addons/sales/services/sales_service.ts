import SalesOrder from '../models/sales_order.ts'
import Contact from '../../contacts/models/contact.ts'
import Invoice from '../../invoicing/models/invoice.ts'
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

export interface CreditLimitCheckResult {
  allowed: boolean
  useCreditLimit: boolean
  creditLimit: number
  currentExposure: number
  openInvoiceBalance: number
  pendingOrdersBalance: number
  totalExposure: number
  excessAmount: number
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

  /**
   * 🛡️ Odoo Kredi Limiti & Risk Kontrolü (Partner Credit Limit Exposure Check)
   * Açık faturalar (ödenmemiş alacaklar) + onaylı bekleyen satış siparişleri toplamını kredi limitiyle kıyaslar.
   */
  async checkCreditLimit(contactId: number, additionalAmount: number = 0): Promise<CreditLimitCheckResult> {
    const contact = await Contact.find(contactId)
    if (!contact) {
      throw new Error('Müşteri kaydı bulunamadı.')
    }

    const creditLimit = Number(contact.creditLimit || 0)
    const useCreditLimit = Boolean(contact.useCreditLimit)

    // 1. Açık satış faturalarının ödenmemiş bakiyesi (amount_residual)
    const invoiceResult = await db.rawQuery(
      `SELECT COALESCE(SUM(amount_residual), 0) AS open_invoices 
       FROM invoices 
       WHERE contact_id = ? AND type = 'out_invoice' AND status = 'posted' AND payment_state != 'paid'`,
      [contactId]
    )
    const invRow = Array.isArray(invoiceResult) ? invoiceResult[0] : invoiceResult.rows?.[0]
    const openInvoiceBalance = roundMoney(Number(invRow?.open_invoices ?? 0))

    // 2. Onaylanmış ancak henüz tamamlanmamış/kapanmamış siparişler
    const orderResult = await db.rawQuery(
      `SELECT COALESCE(SUM(total_amount), 0) AS pending_orders 
       FROM sales_orders 
       WHERE contact_id = ? AND status = 'confirmed'`,
      [contactId]
    )
    const ordRow = Array.isArray(orderResult) ? orderResult[0] : orderResult.rows?.[0]
    const pendingOrdersBalance = roundMoney(Number(ordRow?.pending_orders ?? 0))

    const currentExposure = roundMoney(openInvoiceBalance + pendingOrdersBalance)
    const totalExposure = roundMoney(currentExposure + Number(additionalAmount || 0))

    if (!useCreditLimit) {
      return {
        allowed: true,
        useCreditLimit: false,
        creditLimit,
        currentExposure,
        openInvoiceBalance,
        pendingOrdersBalance,
        totalExposure,
        excessAmount: 0,
      }
    }

    const allowed = totalExposure <= creditLimit
    const excessAmount = allowed ? 0 : roundMoney(totalExposure - creditLimit)

    return {
      allowed,
      useCreditLimit: true,
      creditLimit,
      currentExposure,
      openInvoiceBalance,
      pendingOrdersBalance,
      totalExposure,
      excessAmount,
    }
  }

  /**
   * 🚨 Sipariş Onaylama & Kredi Limiti Denetimi
   * Limit aşılıyorsa 'risk_hold' durumuna alır ve operasyonu bloklar. Force ile aşılabilir.
   */
  async confirmOrderWithRiskCheck(
    orderId: number,
    options?: { force?: boolean }
  ): Promise<{ order: SalesOrder; onRiskHold: boolean; checkResult: CreditLimitCheckResult }> {
    const order = await SalesOrder.find(orderId)
    if (!order) {
      throw new Error('Satış siparişi bulunamadı.')
    }

    const checkResult = await this.checkCreditLimit(order.contactId, order.totalAmount)

    if (checkResult.useCreditLimit && !checkResult.allowed && !options?.force) {
      order.status = 'risk_hold'
      await order.save()
      return {
        order,
        onRiskHold: true,
        checkResult,
      }
    }

    order.status = 'confirmed'
    await order.save()

    return {
      order,
      onRiskHold: false,
      checkResult,
    }
  }
}

export const salesService = new SalesService()
export default salesService


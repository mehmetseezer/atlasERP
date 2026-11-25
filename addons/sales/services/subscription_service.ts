import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import SaleSubscription, { type SubscriptionInterval } from '../models/sale_subscription.ts'
import SaleSubscriptionLine from '../models/sale_subscription_line.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import Contact from '../../contacts/models/contact.ts'
import invoicingService from '../../invoicing/services/invoicing_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { roundMoney } from '../../../app/utils/money.ts'

export interface CreateSubscriptionDTO {
  customerId: number
  planName: string
  recurringInterval: SubscriptionInterval
  startDate?: string
  notes?: string
  lines: Array<{
    productId: number
    qty: number
    unitPrice?: number
  }>
}

export interface BillingProcessResult {
  processedCount: number
  createdInvoices: Array<{
    subscriptionCode: string
    invoiceRef: string
    amount: number
  }>
  errors: Array<{
    subscriptionCode: string
    error: string
  }>
}

export interface SubscriptionMetrics {
  activeCount: number
  pausedCount: number
  totalMRR: number
  totalARR: number
}

/**
 * 🔁 SubscriptionService — Odoo Standartlarında Yinelenen Abonelik ve Sözleşme Yönetimi (sale.subscription)
 * MRR / ARR analitiği, yaşam döngüsü durum makineleri ve mükerrersiz periyodik fatura üretim motoru.
 */
export class SubscriptionService {
  /**
   * 🔢 Sıralı Abonelik Referansı Üretir (Örn: SUB-2026-0001)
   */
  async generateSubscriptionReference(year = new Date().getFullYear()): Promise<string> {
    return generateSequence(SaleSubscription, { prefix: 'SUB', year, padding: 4, column: 'code' })
  }

  /**
   * ➕ Yeni Abonelik Sözleşmesi Oluşturur
   */
  async createSubscription(data: CreateSubscriptionDTO): Promise<SaleSubscription> {
    const customer = await Contact.findOrFail(data.customerId)
    const code = await this.generateSubscriptionReference()

    const startDt = data.startDate ? DateTime.fromISO(data.startDate) : DateTime.now()
    const endDt =
      data.recurringInterval === 'year' ? startDt.plus({ years: 1 }) : startDt.plus({ months: 1 })
    const nextInvoiceDt = startDt

    let totalAmount = 0
    const resolvedLines: Array<{
      productId: number
      qty: number
      unitPrice: number
      subtotal: number
    }> = []

    for (const item of data.lines) {
      const prod = await ProductTemplate.findOrFail(item.productId)
      const unitPrice =
        item.unitPrice !== undefined ? Number(item.unitPrice) : Number(prod.price) || 0
      const qty = Number(item.qty) || 1
      const subtotal = roundMoney(qty * unitPrice)
      totalAmount = roundMoney(totalAmount + subtotal)

      resolvedLines.push({
        productId: prod.id,
        qty,
        unitPrice,
        subtotal,
      })
    }

    const subscription = await db.transaction(async (trx) => {
      const sub = new SaleSubscription()
      sub.useTransaction(trx)
      sub.code = code
      sub.customerId = customer.id
      sub.planName = data.planName
      sub.recurringInterval = data.recurringInterval
      sub.recurringAmount = totalAmount
      sub.currentPeriodStart = startDt
      sub.currentPeriodEnd = endDt
      sub.nextInvoiceDate = nextInvoiceDt
      sub.status = 'draft'
      sub.notes = data.notes || null
      await sub.save()

      for (const lineData of resolvedLines) {
        const line = new SaleSubscriptionLine()
        line.useTransaction(trx)
        line.subscriptionId = sub.id
        line.productId = lineData.productId
        line.qty = lineData.qty
        line.unitPrice = lineData.unitPrice
        line.subtotal = lineData.subtotal
        await line.save()
      }

      return sub
    })

    await audit.log({
      module: 'sales',
      action: 'Abonelik Sözleşmesi Oluşturuldu',
      summary: `[${subscription.code}] "${subscription.planName}" (${data.recurringInterval}) ₺${totalAmount.toLocaleString('tr-TR')} bedelle açıldı.`,
      entityType: 'sale_subscription',
      entityId: subscription.id,
    })

    return subscription
  }

  /**
   * ⚡ Aboneliği Aktifleştirir (draft / paused ➔ active)
   */
  async activateSubscription(subscriptionId: number): Promise<SaleSubscription> {
    const sub = await SaleSubscription.findOrFail(subscriptionId)
    sub.status = 'active'
    await sub.save()

    await audit.log({
      module: 'sales',
      action: 'Abonelik Aktifleştirildi',
      summary: `[${sub.code}] sözleşmesi aktif duruma alındı.`,
      entityType: 'sale_subscription',
      entityId: sub.id,
    })

    return sub
  }

  /**
   * ⏸️ Aboneliği Askıya Alır (active ➔ paused)
   */
  async pauseSubscription(subscriptionId: number): Promise<SaleSubscription> {
    const sub = await SaleSubscription.findOrFail(subscriptionId)
    sub.status = 'paused'
    await sub.save()
    return sub
  }

  /**
   * 🛑 Aboneliği Sonlandırır (active / paused ➔ closed)
   */
  async closeSubscription(subscriptionId: number): Promise<SaleSubscription> {
    const sub = await SaleSubscription.findOrFail(subscriptionId)
    sub.status = 'closed'
    await sub.save()
    return sub
  }

  /**
   * 📊 Toplam MRR / ARR ve Durum İstatistiklerini Döndürür
   */
  async getMetrics(): Promise<SubscriptionMetrics> {
    const subs = await SaleSubscription.all()
    let activeCount = 0
    let pausedCount = 0
    let totalMRR = 0
    let totalARR = 0

    for (const s of subs) {
      if (s.status === 'active') {
        activeCount++
        totalMRR += s.mrr
        totalARR += s.arr
      } else if (s.status === 'paused') {
        pausedCount++
      }
    }

    return {
      activeCount,
      pausedCount,
      totalMRR: roundMoney(totalMRR),
      totalARR: roundMoney(totalARR),
    }
  }

  /**
   * ⚡ Periyodik Faturalama Motoru (Recurring Billing Engine)
   * Vadesi gelen aktif sözleşmeler için Invoicing modülünde otomatik Taslak Müşteri Faturası üretir
   * ve dönemi (+1 ay / +1 yıl) mükerrersiz olarak ilerletir.
   */
  async processRecurringBilling(targetDateStr?: string): Promise<BillingProcessResult> {
    const targetDate = targetDateStr ? DateTime.fromISO(targetDateStr) : DateTime.now()
    const targetDateFormatted = targetDate.toISODate()!

    // Vadesi gelen ve aktif olan abonelikleri bul
    const activeSubs = await SaleSubscription.query()
      .where('status', 'active')
      .where('next_invoice_date', '<=', targetDateFormatted)
      .preload('lines')
      .preload('customer')

    const createdInvoices: BillingProcessResult['createdInvoices'] = []
    const errors: BillingProcessResult['errors'] = []

    for (const sub of activeSubs) {
      try {
        const invLines = sub.lines.map((l) => ({
          productId: l.productId,
          productName: sub.planName,
          quantity: Number(l.qty),
          unitPrice: Number(l.unitPrice),
          taxRate: 0, // Abonelik faturaları KDV'siz düzenlenir; vergi ayrıca uygulanır
        }))

        // Invoicing modülünde taslak fatura aç
        const invoice = await invoicingService.createInvoice({
          type: 'out_invoice',
          contactId: sub.customerId,
          date: targetDateFormatted,
          dueDate: targetDate.plus({ days: 14 }).toISODate()!,
          notes: `[Otomatik Abonelik Faturalaması] ${sub.code} - ${sub.planName} (${sub.recurringInterval})`,
          lines: invLines,
        })

        createdInvoices.push({
          subscriptionCode: sub.code,
          invoiceRef: invoice.ref,
          amount: Number(invoice.totalAmount),
        })

        // Abonelik dönemini ilerlet (+1 ay veya +1 yıl)
        const currentStart = DateTime.fromJSDate(new Date(sub.nextInvoiceDate as any))
        const nextStart =
          sub.recurringInterval === 'year'
            ? currentStart.plus({ years: 1 })
            : currentStart.plus({ months: 1 })
        const nextEnd =
          sub.recurringInterval === 'year'
            ? nextStart.plus({ years: 1 })
            : nextStart.plus({ months: 1 })

        sub.currentPeriodStart = nextStart
        sub.currentPeriodEnd = nextEnd
        sub.nextInvoiceDate = nextStart
        await sub.save()

        await audit.log({
          module: 'sales',
          action: 'Abonelik Faturası Kesildi',
          summary: `[${sub.code}] için ${invoice.ref} numaralı ₺${invoice.totalAmount} tutarında fatura oluşturuldu.`,
          entityType: 'invoice',
          entityId: invoice.id,
        })
      } catch (err: any) {
        errors.push({
          subscriptionCode: sub.code,
          error: err.message || 'Fatura oluşturulamadı',
        })
      }
    }

    return {
      processedCount: createdInvoices.length,
      createdInvoices,
      errors,
    }
  }
}

export const subscriptionService = new SubscriptionService()
export default subscriptionService

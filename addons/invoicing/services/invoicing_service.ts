import Invoice from '../models/invoice.ts'
import InvoiceLine from '../models/invoice_line.ts'
import InvoicePayment from '../models/invoice_payment.ts'
import SalesOrder from '../../sales/models/sales_order.ts'
import PurchaseOrder from '../../purchase/models/purchase_order.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { roundMoney, calcVat } from '../../../app/utils/money.ts'
import db from '@adonisjs/lucid/services/db'
import {
  type InvoiceType,
  type PaymentMethod,
  isPaymentMethod,
  getInvoiceTypeMeta,
} from '../constants.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { SYSTEM_DEFAULTS } from '../../base/constants.ts'

export interface InvoicingKPIs {
  totalReceivables: number // Müşterilerden Toplam Alacak
  totalPayables: number // Tedarikçilere Toplam Borç
  totalPaid: number // Bu Dönem Tahsil Edilen/Ödenen
  openInvoicesCount: number
}

export class InvoicingService {
  /**
   * 🔢 Otomatik Seri Numarası Üretimi (INV-2026-0001 veya BILL-2026-0001)
   */
  async generateInvoiceReference(type: InvoiceType): Promise<string> {
    const meta = getInvoiceTypeMeta(type)
    return generateSequence(Invoice, { prefix: meta.prefix, padding: 4 })
  }

  /**
   * 📊 Finansal Gösterge Paneli İstatistikleri (Optimize SQL Agregasyonu)
   */
  async calculateStats(): Promise<InvoicingKPIs> {
    const [receivablesResult, payablesResult, openCountResult, paidResult] = await Promise.all([
      db.rawQuery(
        `SELECT COALESCE(SUM(amount_residual), 0) AS total FROM invoices WHERE type = 'out_invoice' AND status != 'cancelled' AND payment_state != 'paid'`
      ),
      db.rawQuery(
        `SELECT COALESCE(SUM(amount_residual), 0) AS total FROM invoices WHERE type = 'in_invoice' AND status != 'cancelled' AND payment_state != 'paid'`
      ),
      db.rawQuery(
        `SELECT COUNT(*) AS total FROM invoices WHERE status != 'cancelled' AND payment_state != 'paid'`
      ),
      db.rawQuery(`SELECT COALESCE(SUM(amount), 0) AS total FROM invoice_payments`),
    ])

    const recRow = Array.isArray(receivablesResult)
      ? receivablesResult[0]
      : receivablesResult.rows?.[0]
    const payRow = Array.isArray(payablesResult) ? payablesResult[0] : payablesResult.rows?.[0]
    const countRow = Array.isArray(openCountResult) ? openCountResult[0] : openCountResult.rows?.[0]
    const paidRow = Array.isArray(paidResult) ? paidResult[0] : paidResult.rows?.[0]

    return {
      totalReceivables: Number(recRow?.total ?? 0),
      totalPayables: Number(payRow?.total ?? 0),
      openInvoicesCount: Number(countRow?.total ?? 0),
      totalPaid: Number(paidRow?.total ?? 0),
    }
  }

  /**
   * 🧾 Satış Siparişinden Tek Tıkla Müşteri Faturası Oluşturma
   */
  async createFromSalesOrder(salesOrderId: number): Promise<Invoice> {
    const order = await SalesOrder.query()
      .where('id', salesOrderId)
      .preload('lines')
      .preload('customer')
      .first()

    if (!order) {
      throw new Error('Satış siparişi bulunamadı.')
    }

    // Bu siparişe ait daha önce oluşturulmuş fatura var mı kontrol et
    const existing = await Invoice.query()
      .where('source_document', order.ref)
      .where('status', '!=', 'cancelled')
      .first()

    if (existing) {
      return existing
    }

    const today = new Date().toISOString().split('T')[0]
    const vatRate = SYSTEM_DEFAULTS.defaultVatRate
    const outMeta = getInvoiceTypeMeta('out_invoice')

    let invoice: Invoice = new Invoice()
    await db.transaction(async (trx) => {
      // 🔒 Sequence transaction içinde alınıyor — mükerrer ref önlendi
      const ref = await generateSequence(Invoice, {
        prefix: outMeta.prefix,
        padding: 4,
        client: trx,
      })
      let untaxedAmount = 0
      let taxAmount = 0

      // Kalemleri hesapla
      interface InvoiceLineData {
        productId: number
        productName: string
        qty: number
        unitPrice: number
        taxRate: number
        taxAmount: number
        subtotal: number
      }
      const linesData: InvoiceLineData[] = []
      for (const line of order.lines) {
        const lineUntaxed = roundMoney(Number(line.subtotal) || line.qty * line.unitPrice)
        const { vat: lineTax, total: lineSubtotal } = calcVat(lineUntaxed, vatRate * 100)
        untaxedAmount = roundMoney(untaxedAmount + lineUntaxed)
        taxAmount = roundMoney(taxAmount + lineTax)

        linesData.push({
          productId: line.productId,
          productName: line.productName,
          qty: line.qty,
          unitPrice: line.unitPrice,
          taxRate: vatRate * 100,
          taxAmount: lineTax,
          subtotal: lineSubtotal,
        })
      }

      const totalAmount = roundMoney(untaxedAmount + taxAmount)

      invoice = new Invoice()
      invoice.useTransaction(trx)
      invoice.ref = ref
      invoice.type = 'out_invoice'
      invoice.contactId = order.contactId ?? order.partnerId ?? 0
      invoice.invoiceDate = today
      invoice.dueDate = today
      invoice.status = 'posted' // Onaylı fatura
      invoice.paymentState = 'not_paid'
      invoice.sourceDocument = order.ref
      invoice.untaxedAmount = untaxedAmount
      invoice.taxAmount = taxAmount
      invoice.totalAmount = totalAmount
      invoice.currencyId = order.currencyId || null
      invoice.currencyRate = order.currencyRate || 1.0
      invoice.amountTotalCurrency = order.amountTotalCurrency
        ? roundMoney(order.amountTotalCurrency * (1 + vatRate))
        : totalAmount
      invoice.amountPaid = 0
      invoice.amountResidual = totalAmount
      invoice.notes = `"${order.ref}" referanslı satış siparişinden otomatik oluşturuldu.`
      await invoice.save()

      for (const ld of linesData) {
        const invLine = new InvoiceLine()
        invLine.useTransaction(trx)
        invLine.invoiceId = invoice.id
        invLine.productId = ld.productId
        invLine.productName = ld.productName
        invLine.qty = ld.qty
        invLine.unitPrice = ld.unitPrice
        invLine.taxRate = ld.taxRate
        invLine.taxAmount = ld.taxAmount
        invLine.subtotal = ld.subtotal
        await invLine.save()
      }
    })

    const ref = invoice.ref
    // ⚡ Genel Muhasebe Çift Taraflı Yevmiye Kaydı (120 Alıcılar ➔ 600 Hasılat & 391 KDV)
    try {
      const generalLedgerService = (await import('./general_ledger_service.ts')).default
      await generalLedgerService.createJournalFromInvoice(invoice.id)
    } catch (err) {
      console.warn(
        `[atlas:invoicing] Fatura #${invoice.id} (${invoice.ref}) için otomatik yevmiye oluşturulamadı:`,
        err
      )
    }

    // 📧 Otomatik E-Posta Bildirimi Gönder
    try {
      const mailService = (await import('../../base/services/mail_service.ts')).default
      const loadedInvoice = await Invoice.query().where('id', invoice.id).preload('contact').first()
      if (loadedInvoice) await mailService.onInvoicePosted(loadedInvoice)
    } catch (err) {
      console.warn(
        `[atlas:invoicing] Fatura #${invoice.id} için bildirim e-postası gönderilemedi:`,
        err
      )
    }

    await audit.log({
      module: 'invoicing',
      action: 'Müşteri Faturası Kesildi',
      summary: `"${ref}" numaralı müşteri faturası oluşturuldu (${order.ref}).`,
      details: `Toplam: ₺${invoice.totalAmount.toLocaleString('tr-TR', { minimumFractionDigits: 2 })} (KDV: ₺${invoice.taxAmount.toLocaleString('tr-TR')})`,
      entityType: 'invoice',
      entityId: invoice.id,
    })

    return invoice
  }

  /**
   * 🧾 Satın Alma Siparişinden Tek Tıkla Tedarikçi Faturası Oluşturma
   */
  async createFromPurchaseOrder(purchaseOrderId: number): Promise<Invoice> {
    const pOrder = await PurchaseOrder.query()
      .where('id', purchaseOrderId)
      .preload('lines')
      .preload('supplier')
      .first()

    if (!pOrder) {
      throw new Error('Satın alma siparişi bulunamadı.')
    }

    const existing = await Invoice.query()
      .where('source_document', pOrder.ref)
      .where('status', '!=', 'cancelled')
      .first()

    if (existing) {
      return existing
    }

    const today = new Date().toISOString().split('T')[0]
    const vatRate = SYSTEM_DEFAULTS.defaultVatRate
    const inMeta = getInvoiceTypeMeta('in_invoice')

    let invoice: Invoice = new Invoice()
    await db.transaction(async (trx) => {
      // 🔒 Sequence transaction içinde alınıyor — mükerrer ref önlendi
      const ref = await generateSequence(Invoice, {
        prefix: inMeta.prefix,
        padding: 4,
        client: trx,
      })
      let untaxedAmount = 0
      let taxAmount = 0

      interface PurchaseInvoiceLineData {
        productId: number
        productName: string
        qty: number
        unitPrice: number
        taxRate: number
        taxAmount: number
        subtotal: number
      }
      const linesData: PurchaseInvoiceLineData[] = []
      for (const line of pOrder.lines) {
        const lineUntaxed = roundMoney(Number(line.subtotal) || line.qty * line.unitPrice)
        const { vat: lineTax, total: lineSubtotal } = calcVat(lineUntaxed, vatRate * 100)
        untaxedAmount = roundMoney(untaxedAmount + lineUntaxed)
        taxAmount = roundMoney(taxAmount + lineTax)

        linesData.push({
          productId: line.productId,
          productName: line.productName,
          qty: line.qty,
          unitPrice: line.unitPrice,
          taxRate: vatRate * 100,
          taxAmount: lineTax,
          subtotal: lineSubtotal,
        })
      }

      const totalAmount = roundMoney(untaxedAmount + taxAmount)

      invoice = new Invoice()
      invoice.useTransaction(trx)
      invoice.ref = ref
      invoice.type = 'in_invoice'
      invoice.contactId = pOrder.supplierId
      invoice.invoiceDate = today
      invoice.dueDate = today
      invoice.status = 'posted'
      invoice.paymentState = 'not_paid'
      invoice.sourceDocument = pOrder.ref
      invoice.untaxedAmount = untaxedAmount
      invoice.taxAmount = taxAmount
      invoice.totalAmount = totalAmount
      invoice.currencyId = pOrder.currencyId || null
      invoice.currencyRate = pOrder.currencyRate || 1.0
      invoice.amountTotalCurrency = pOrder.amountTotalCurrency
        ? roundMoney(pOrder.amountTotalCurrency * (1 + vatRate))
        : totalAmount
      invoice.amountPaid = 0
      invoice.amountResidual = totalAmount
      invoice.notes = `"${pOrder.ref}" referanslı satın alma siparişinden otomatik oluşturuldu.`
      await invoice.save()

      for (const ld of linesData) {
        const invLine = new InvoiceLine()
        invLine.useTransaction(trx)
        invLine.invoiceId = invoice.id
        invLine.productId = ld.productId
        invLine.productName = ld.productName
        invLine.qty = ld.qty
        invLine.unitPrice = ld.unitPrice
        invLine.taxRate = ld.taxRate
        invLine.taxAmount = ld.taxAmount
        invLine.subtotal = ld.subtotal
        await invLine.save()
      }
    })

    const ref = invoice.ref

    // ⚡ Genel Muhasebe Çift Taraflı Yevmiye Kaydı (770 Gider & 191 KDV ➔ 320 Satıcılar)
    try {
      const generalLedgerService = (await import('./general_ledger_service.ts')).default
      await generalLedgerService.createJournalFromInvoice(invoice.id)
    } catch {
      // sessizce devam et
    }

    await audit.log({
      module: 'invoicing',
      action: 'Tedarikçi Faturası İşlendi',
      summary: `"${ref}" numaralı tedarikçi faturası kaydedildi (${pOrder.ref}).`,
      details: `Toplam: ₺${invoice.totalAmount.toLocaleString('tr-TR', { minimumFractionDigits: 2 })}`,
      entityType: 'invoice',
      entityId: invoice.id,
    })

    return invoice
  }

  /**
   * ➕ Yeni Fatura Oluşturma (Parametre Bazlı)
   */
  async createInvoice(data: {
    type: InvoiceType
    contactId: number
    date?: string
    dueDate?: string
    currencyId?: number | null
    currencyRate?: number
    notes?: string
    lines: Array<{
      name?: string
      productId?: number
      productName?: string
      quantity: number
      unitPrice: number
      taxRate?: number
    }>
  }): Promise<Invoice> {
    const meta = getInvoiceTypeMeta(data.type)
    const today = data.date || new Date().toISOString().split('T')[0]
    const due = data.dueDate || today

    let invoice: Invoice = new Invoice()
    await db.transaction(async (trx) => {
      const ref = await generateSequence(Invoice, { prefix: meta.prefix, padding: 4, client: trx })
      let untaxedAmount = 0
      let taxAmount = 0

      interface CleanLineData {
        productId: number | null
        productName: string
        qty: number
        unitPrice: number
        taxRate: number
        taxAmount: number
        subtotal: number
      }

      const linesData: CleanLineData[] = []
      for (const line of data.lines) {
        const qty = Number(line.quantity) || 1
        const unitPrice = Number(line.unitPrice) || 0
        const taxRate = line.taxRate !== undefined ? Number(line.taxRate) : 20
        const lineUntaxed = roundMoney(qty * unitPrice)
        const { vat: lineTax, total: lineSubtotal } = calcVat(lineUntaxed, taxRate)

        untaxedAmount = roundMoney(untaxedAmount + lineUntaxed)
        taxAmount = roundMoney(taxAmount + lineTax)

        linesData.push({
          productId: line.productId || null,
          productName: line.productName || line.name || 'Kalem',
          qty,
          unitPrice,
          taxRate,
          taxAmount: lineTax,
          subtotal: lineSubtotal,
        })
      }

      const totalAmount = roundMoney(untaxedAmount + taxAmount)

      invoice = new Invoice()
      invoice.useTransaction(trx)
      invoice.ref = ref
      invoice.type = data.type
      invoice.contactId = data.contactId
      invoice.invoiceDate = today
      invoice.dueDate = due
      invoice.status = 'draft'
      invoice.paymentState = 'not_paid'
      invoice.untaxedAmount = untaxedAmount
      invoice.taxAmount = taxAmount
      invoice.totalAmount = totalAmount
      invoice.currencyId = data.currencyId || null
      invoice.currencyRate = data.currencyRate || 1.0
      invoice.amountTotalCurrency = totalAmount
      invoice.amountPaid = 0
      invoice.amountResidual = totalAmount
      invoice.notes = data.notes || null
      await invoice.save()

      for (const ld of linesData) {
        const invLine = new InvoiceLine()
        invLine.useTransaction(trx)
        invLine.invoiceId = invoice.id
        invLine.productId = ld.productId
        invLine.productName = ld.productName
        invLine.qty = ld.qty
        invLine.unitPrice = ld.unitPrice
        invLine.taxRate = ld.taxRate
        invLine.taxAmount = ld.taxAmount
        invLine.subtotal = ld.subtotal
        await invLine.save()
      }
    })

    return invoice
  }

  /**
   * ⚡ Faturayı Onaylar (draft ➔ posted) ve Otomatik Yevmiye Fişi Üretir
   */
  async postInvoice(invoiceId: number): Promise<Invoice> {
    const invoice = await Invoice.query()
      .where('id', invoiceId)
      .preload('lines')
      .preload('contact')
      .firstOrFail()
    if (invoice.status === 'posted') return invoice

    invoice.status = 'posted'
    await invoice.save()

    // Çift taraflı yevmiye fişini oluştur
    try {
      const { default: generalLedgerService } = await import('./general_ledger_service.ts')
      const isOut = invoice.type === 'out_invoice'
      const journalType = isOut ? 'sales' : 'purchase'
      const arAccount = isOut
        ? await generalLedgerService
            .ensureDefaultAccounts()
            .then(() => import('../models/account_account.ts'))
            .then((m) => m.default.findBy('code', '120'))
        : await generalLedgerService
            .ensureDefaultAccounts()
            .then(() => import('../models/account_account.ts'))
            .then((m) => m.default.findBy('code', '320'))
      const revAccount = isOut
        ? await (await import('../models/account_account.ts')).default.findBy('code', '600')
        : await (await import('../models/account_account.ts')).default.findBy('code', '770')
      const vatAccount = isOut
        ? await (await import('../models/account_account.ts')).default.findBy('code', '391')
        : await (await import('../models/account_account.ts')).default.findBy('code', '191')

      if (arAccount && revAccount && vatAccount) {
        const total = Number(invoice.totalAmount)
        const untaxed = Number(invoice.untaxedAmount)
        const tax = Number(invoice.taxAmount)

        await generalLedgerService.createManualJournalEntry({
          name: `YEV-${invoice.ref}`,
          date: invoice.invoiceDate,
          journalType: journalType as any,
          ref: invoice.ref,
          notes: `Fatura onayı: ${invoice.ref} - ${invoice.contact?.name || ''}`,
          items: isOut
            ? [
                {
                  accountId: arAccount.id,
                  name: `Müşteri Alacağı (${invoice.contact?.name || ''})`,
                  debit: total,
                  credit: 0,
                },
                { accountId: revAccount.id, name: 'Yurtiçi Satışlar', debit: 0, credit: untaxed },
                ...(tax > 0
                  ? [{ accountId: vatAccount.id, name: 'Hesaplanan KDV', debit: 0, credit: tax }]
                  : []),
              ]
            : [
                {
                  accountId: revAccount.id,
                  name: 'Genel Yönetim Giderleri',
                  debit: untaxed,
                  credit: 0,
                },
                ...(tax > 0
                  ? [{ accountId: vatAccount.id, name: 'İndirilecek KDV', debit: tax, credit: 0 }]
                  : []),
                {
                  accountId: arAccount.id,
                  name: `Tedarikçi Borcu (${invoice.contact?.name || ''})`,
                  debit: 0,
                  credit: total,
                },
              ],
        })
      }
    } catch (err) {
      console.debug('[atlas:invoicing] Otomatik yevmiye oluşturulamadı:', (err as Error)?.message)
    }

    return invoice
  }

  /**
   * 💳 Faturaya Ödeme / Tahsilat Kaydı İşleme (Çoklu Para Birimi & Kur Farkı Destekli)
   */
  async registerPayment(
    invoiceId: number,
    amount: number,
    paymentMethod: PaymentMethod | string,
    reference?: string,
    notes?: string,
    options?: {
      paymentDate?: string
      currencyRate?: number
      amountCurrency?: number
      currencyId?: number
    }
  ): Promise<{ invoice: Invoice; payment: InvoicePayment }> {
    const invoice = await Invoice.find(invoiceId)
    if (!invoice) {
      throw new Error('Fatura bulunamadı.')
    }

    // 🛡️ State Guard: Ödenmiş faturaya tekrar ödeme alınamaz
    if (invoice.paymentState === 'paid') {
      throw new Error('Bu fatura zaten tamı tamanına ödenmiş. Mükerrer ödeme işlemi engellendi.')
    }

    // 🛡️ State Guard: İptal faturasına ödeme alınamaz
    if (invoice.status === 'cancelled') {
      throw new Error('İptal edilmiş bir faturaya ödeme yapılamaz.')
    }

    const today = new Date().toISOString().split('T')[0]
    const payDate = options?.paymentDate || today

    const isForeign = Boolean(invoice.currencyId)
    const invRate = Number(invoice.currencyRate) || 1.0
    const payRate = options?.currencyRate ? Number(options.currencyRate) : invRate

    let amountCurrency: number | null = null
    let actualPaidTry = roundMoney(amount, 2)
    let bookDeductionTry = actualPaidTry

    if (isForeign) {
      if (options?.amountCurrency && Number(options.amountCurrency) > 0) {
        amountCurrency = roundMoney(Number(options.amountCurrency), 2)
        actualPaidTry = roundMoney(amountCurrency * payRate, 2)
        bookDeductionTry = roundMoney(amountCurrency * invRate, 2)
      } else {
        // Amount verildiğinde döviz miktarını hesapla
        amountCurrency = roundMoney(actualPaidTry / payRate, 2)
        bookDeductionTry = roundMoney(amountCurrency * invRate, 2)
      }
    }

    if (actualPaidTry <= 0) {
      throw new Error("Ödeme tutarı 0'dan büyük olmalıdır.")
    }

    let payment: InvoicePayment = new InvoicePayment()
    await db.transaction(async (trx) => {
      payment = new InvoicePayment()
      payment.useTransaction(trx)
      payment.invoiceId = invoice.id
      payment.amount = actualPaidTry
      payment.paymentDate = payDate
      payment.paymentMethod = isPaymentMethod(paymentMethod) ? paymentMethod : 'bank_transfer'
      payment.reference = reference || null
      payment.notes = notes || null

      let fxAmount = 0
      if (isForeign && amountCurrency && Math.abs(payRate - invRate) > 0.000001) {
        const diffTry = roundMoney(
          roundMoney(amountCurrency * payRate) - roundMoney(amountCurrency * invRate)
        )
        fxAmount = invoice.type === 'out_invoice' ? diffTry : -diffTry
      }

      payment.fxAmount = fxAmount

      if (isForeign) {
        payment.currencyId = options?.currencyId || invoice.currencyId
        payment.currencyRate = payRate
        payment.amountCurrency = amountCurrency
      }

      await payment.save()

      const newPaid = roundMoney(Number(invoice.amountPaid) + bookDeductionTry, 2)
      const newResidual = roundMoney(Number(invoice.totalAmount) - newPaid, 2)

      invoice.useTransaction(trx)
      invoice.amountPaid = newPaid
      invoice.amountResidual = Math.max(0, newResidual)

      if (invoice.amountResidual <= 0.01) {
        invoice.paymentState = 'paid'
      } else {
        invoice.paymentState = 'partial'
      }

      await invoice.save()
    })

    // ⚡ Genel Muhasebe Kasa / Banka Tahsilat/Ödeme Yevmiye Kaydı (100/102 ➔ 120/320 + 646/656)
    try {
      const generalLedgerService = (await import('./general_ledger_service.ts')).default
      const entry = await generalLedgerService.createJournalFromPayment(payment.id)
      if (entry) {
        payment.journalEntryId = entry.id
      }
    } catch (err) {
      console.warn(
        `[atlas:invoicing] Ödeme #${payment.id} için tahsilat yevmiye fişi oluşturulamadı:`,
        err
      )
    }

    try {
      await payment.refresh()
    } catch (err) {
      console.warn(`[atlas:invoicing] Ödeme #${payment.id} modeli yenilenemedi:`, err)
    }

    const actionText = invoice.type === 'out_invoice' ? 'Tahsilat Alındı' : 'Ödeme Yapıldı'
    await audit.log({
      module: 'invoicing',
      action: actionText,
      summary: `"${invoice.ref}" faturası için ₺${actualPaidTry.toLocaleString('tr-TR')} ${actionText.toLowerCase()}.${isForeign ? ` ($${amountCurrency} @ ${payRate.toFixed(4)})` : ''}`,
      details: `Kalan Borç: ₺${invoice.amountResidual.toLocaleString('tr-TR')}, Yöntem: ${paymentMethod}`,
      entityType: 'invoice',
      entityId: invoice.id,
    })

    return { invoice, payment }
  }

  /**
   * 📅 Çok Satırlı Vade & Taksit Matrisi Hesaplama Motoru (Odoo Complex Payment Terms Schedule)
   * 'percent', 'fixed' ve 'balance' kurallarına göre faturanın her taksitinin tutar ve vade tarihini hesaplar.
   */
  async computePaymentSchedule(
    totalAmount: number,
    paymentTermId: number,
    baseDate: any = null
  ): Promise<{
    paymentTermName: string
    totalAmount: number
    installments: Array<{
      installment: number
      dueDate: string
      amount: number
      percent: number
      valueType: string
      days: number
      description: string
    }>
    finalDueDate: string
  }> {
    const { DateTime } = await import('luxon')
    const start = baseDate instanceof DateTime ? baseDate : DateTime.now()
    const PaymentTerm = (await import('../models/payment_term.ts')).default
    const term = await PaymentTerm.query()
      .where('id', paymentTermId)
      .preload('lines', (q) => q.orderBy('days', 'asc').orderBy('id', 'asc'))
      .first()

    if (!term || !term.lines || term.lines.length === 0) {
      const defaultDueDate = start.toISODate() || new Date().toISOString().split('T')[0]
      return {
        paymentTermName: term ? term.name : 'Peşin',
        totalAmount: roundMoney(totalAmount),
        installments: [
          {
            installment: 1,
            dueDate: defaultDueDate,
            amount: roundMoney(totalAmount),
            percent: 100,
            valueType: 'balance',
            days: 0,
            description: 'Peşin / Standart Ödeme',
          },
        ],
        finalDueDate: defaultDueDate,
      }
    }

    const installments: Array<{
      installment: number
      dueDate: string
      amount: number
      percent: number
      valueType: string
      days: number
      description: string
    }> = []

    let remainingAmount = roundMoney(totalAmount)
    let installmentIndex = 1

    for (const line of term.lines) {
      if (line.valueType === 'balance') continue

      const targetDate =
        start.plus({ days: Number(line.days) || 0 }).toISODate() || start.toISODate()!
      let lineAmount = 0
      let percentCalc = 0

      if (line.valueType === 'percent') {
        percentCalc = Number(line.value) || 0
        lineAmount = roundMoney((totalAmount * percentCalc) / 100)
      } else if (line.valueType === 'fixed') {
        lineAmount = roundMoney(Math.min(Number(line.value) || 0, remainingAmount))
        percentCalc = totalAmount > 0 ? roundMoney((lineAmount / totalAmount) * 100) : 0
      }

      remainingAmount = roundMoney(remainingAmount - lineAmount)

      installments.push({
        installment: installmentIndex++,
        dueDate: targetDate,
        amount: lineAmount,
        percent: percentCalc,
        valueType: line.valueType,
        days: Number(line.days) || 0,
        description: `${line.days > 0 ? `${line.days} Gün Vadeli ` : 'Peşin '}(%${percentCalc})`,
      })
    }

    const balanceLine = term.lines.find((l) => l.valueType === 'balance')
    if (balanceLine || remainingAmount > 0.001) {
      const days = balanceLine ? Number(balanceLine.days) || 0 : 0
      const targetDate = start.plus({ days }).toISODate() || start.toISODate()!
      const balanceAmount = roundMoney(remainingAmount)
      const percentCalc = totalAmount > 0 ? roundMoney((balanceAmount / totalAmount) * 100) : 0

      installments.push({
        installment: installmentIndex++,
        dueDate: targetDate,
        amount: balanceAmount,
        percent: percentCalc,
        valueType: 'balance',
        days,
        description: `${days > 0 ? `${days} Gün Vadeli Kalan Bakiye` : 'Kalan Bakiye'} (%${percentCalc})`,
      })
    }

    const finalDueDate =
      installments.length > 0 ? installments[installments.length - 1].dueDate : start.toISODate()!

    return {
      paymentTermName: term.name,
      totalAmount: roundMoney(totalAmount),
      installments,
      finalDueDate,
    }
  }

  /**
   * 📊 Odoo Standartlarında Müşteri/Tedarikçi Borç & Alacak Yaşlandırma Raporu (Aged Partner Balance)
   * 0-30 gün, 31-60 gün, 61-90 gün, 90+ gün gecikme dilimlerine göre bakiye analizi yapar.
   */
  async calculateAgedBalance(
    type: 'out_invoice' | 'in_invoice' = 'out_invoice',
    asOfDateInput?: any
  ): Promise<{
    type: 'out_invoice' | 'in_invoice'
    asOfDate: string
    totalSummary: {
      current: number
      days1_30: number
      days31_60: number
      days61_90: number
      days90_plus: number
      total: number
    }
    partners: Array<{
      partnerId: number
      partnerName: string
      buckets: {
        current: number
        days1_30: number
        days31_60: number
        days61_90: number
        days90_plus: number
        total: number
      }
    }>
  }> {
    const { DateTime } = await import('luxon')
    const asOf = asOfDateInput instanceof DateTime ? asOfDateInput : DateTime.now()
    const asOfIso = asOf.toISODate() || new Date().toISOString().split('T')[0]

    const openInvoices = await Invoice.query()
      .where('type', type)
      .where('status', '!=', 'cancelled')
      .where('paymentState', '!=', 'paid')
      .preload('contact')

    const partnerMap = new Map<number, { partnerName: string; buckets: any }>()
    const totalSummary = {
      current: 0,
      days1_30: 0,
      days31_60: 0,
      days61_90: 0,
      days90_plus: 0,
      total: 0,
    }

    for (const inv of openInvoices) {
      const residual =
        Number(inv.amountResidual) || Number(inv.totalAmount) - Number(inv.amountPaid || 0)
      if (residual <= 0.01) continue

      const dueDateTime = inv.dueDate
        ? DateTime.fromISO(inv.dueDate)
        : DateTime.fromISO(inv.invoiceDate)
      const diffDays = Math.floor(asOf.diff(dueDateTime, 'days').days)

      const pId = inv.contactId || 0
      const pName = inv.contact ? inv.contact.name : `Cari #${pId}`

      if (!partnerMap.has(pId)) {
        partnerMap.set(pId, {
          partnerName: pName,
          buckets: {
            current: 0,
            days1_30: 0,
            days31_60: 0,
            days61_90: 0,
            days90_plus: 0,
            total: 0,
          },
        })
      }

      const pData = partnerMap.get(pId)!

      if (diffDays <= 0) {
        pData.buckets.current = roundMoney(pData.buckets.current + residual)
        totalSummary.current = roundMoney(totalSummary.current + residual)
      } else if (diffDays <= 30) {
        pData.buckets.days1_30 = roundMoney(pData.buckets.days1_30 + residual)
        totalSummary.days1_30 = roundMoney(totalSummary.days1_30 + residual)
      } else if (diffDays <= 60) {
        pData.buckets.days31_60 = roundMoney(pData.buckets.days31_60 + residual)
        totalSummary.days31_60 = roundMoney(totalSummary.days31_60 + residual)
      } else if (diffDays <= 90) {
        pData.buckets.days61_90 = roundMoney(pData.buckets.days61_90 + residual)
        totalSummary.days61_90 = roundMoney(totalSummary.days61_90 + residual)
      } else {
        pData.buckets.days90_plus = roundMoney(pData.buckets.days90_plus + residual)
        totalSummary.days90_plus = roundMoney(totalSummary.days90_plus + residual)
      }

      pData.buckets.total = roundMoney(pData.buckets.total + residual)
      totalSummary.total = roundMoney(totalSummary.total + residual)
    }

    const partners = Array.from(partnerMap.entries()).map(([partnerId, val]) => ({
      partnerId,
      partnerName: val.partnerName,
      buckets: val.buckets,
    }))

    return {
      type,
      asOfDate: asOfIso,
      totalSummary,
      partners,
    }
  }
}

const invoicingService = new InvoicingService()
export default invoicingService

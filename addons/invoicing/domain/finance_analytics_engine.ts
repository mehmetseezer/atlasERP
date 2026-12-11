import { DateTime } from 'luxon'

export interface OpenInvoiceInput {
  id: number
  ref: string
  contactId: number
  partnerName: string
  invoiceDate: string
  dueDate: string | null
  totalAmount: number
  amountResidual: number
}

export interface AgingPartnerRow {
  contactId: number
  partnerName: string
  invoiceCount: number
  notDue: number
  days1to30: number
  days31to60: number
  days61to90: number
  days90Plus: number
  totalResidual: number
  maxDaysOverdue: number
}

export interface AgingSummary {
  totalResidual: number
  notDueTotal: number
  days1to30Total: number
  days31to60Total: number
  days61to90Total: number
  days90PlusTotal: number
  overdueTotal: number
  overdueSharePct: number
  partnerRows: AgingPartnerRow[]
  openInvoices: Array<OpenInvoiceInput & { daysOverdue: number; bucket: string }>
}

export interface TaxInvoiceInput {
  id: number
  ref: string
  type: 'out_invoice' | 'in_invoice' | string
  partnerName: string
  invoiceDate: string
  untaxedAmount: number
  taxAmount: number
  totalAmount: number
  taxRate?: number
}

export interface TaxRateBucket {
  rateLabel: string
  rate: number
  salesBase: number
  salesTax: number
  purchaseBase: number
  purchaseTax: number
  netTax: number
}

export interface TaxReturnSummary {
  salesBaseTotal: number
  outputVatTotal: number // Hesaplanan KDV
  purchaseBaseTotal: number
  inputVatTotal: number // İndirilecek KDV
  netVatPayable: number // > 0 Ödenecek KDV
  netVatCarryforward: number // > 0 Sonraki Döneme Devreden KDV
  rateBuckets: TaxRateBucket[]
  invoiceCount: number
  billCount: number
}

export const TURKISH_MONTH_NAMES = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
] as const

export class FinanceAnalyticsEngine {
  static computeAging(invoices: OpenInvoiceInput[], asOf = DateTime.now()): AgingSummary {
    const partnerMap = new Map<number, AgingPartnerRow>()
    const openInvoices: Array<OpenInvoiceInput & { daysOverdue: number; bucket: string }> = []

    let notDueTotal = 0
    let days1to30Total = 0
    let days31to60Total = 0
    let days61to90Total = 0
    let days90PlusTotal = 0

    for (const inv of invoices) {
      const residual = Math.max(0, Number(inv.amountResidual || 0))
      if (residual <= 0.005) continue

      const dueStr = inv.dueDate || inv.invoiceDate
      const dueDt = DateTime.fromISO(dueStr)
      const daysOverdue = dueDt.isValid ? Math.floor(asOf.diff(dueDt, 'days').days) : 0

      let bucket = 'Vadesi Gelmemiş'
      if (daysOverdue <= 0) {
        notDueTotal += residual
      } else if (daysOverdue <= 30) {
        days1to30Total += residual
        bucket = '1–30 Gün'
      } else if (daysOverdue <= 60) {
        days31to60Total += residual
        bucket = '31–60 Gün'
      } else if (daysOverdue <= 90) {
        days61to90Total += residual
        bucket = '61–90 Gün'
      } else {
        days90PlusTotal += residual
        bucket = '90+ Gün'
      }

      openInvoices.push({ ...inv, amountResidual: residual, daysOverdue, bucket })

      const existing = partnerMap.get(inv.contactId) || {
        contactId: inv.contactId,
        partnerName: inv.partnerName || `Cari #${inv.contactId}`,
        invoiceCount: 0,
        notDue: 0,
        days1to30: 0,
        days31to60: 0,
        days61to90: 0,
        days90Plus: 0,
        totalResidual: 0,
        maxDaysOverdue: 0,
      }

      existing.invoiceCount += 1
      existing.totalResidual += residual
      if (daysOverdue > existing.maxDaysOverdue) existing.maxDaysOverdue = daysOverdue
      if (daysOverdue <= 0) existing.notDue += residual
      else if (daysOverdue <= 30) existing.days1to30 += residual
      else if (daysOverdue <= 60) existing.days31to60 += residual
      else if (daysOverdue <= 90) existing.days61to90 += residual
      else existing.days90Plus += residual

      partnerMap.set(inv.contactId, existing)
    }

    const totalResidual =
      notDueTotal + days1to30Total + days31to60Total + days61to90Total + days90PlusTotal
    const overdueTotal = days1to30Total + days31to60Total + days61to90Total + days90PlusTotal
    const overdueSharePct =
      totalResidual > 0 ? Number(((overdueTotal / totalResidual) * 100).toFixed(1)) : 0

    const partnerRows = Array.from(partnerMap.values()).sort(
      (a, b) => b.totalResidual - a.totalResidual
    )
    openInvoices.sort((a, b) => b.daysOverdue - a.daysOverdue)

    return {
      totalResidual,
      notDueTotal,
      days1to30Total,
      days31to60Total,
      days61to90Total,
      days90PlusTotal,
      overdueTotal,
      overdueSharePct,
      partnerRows,
      openInvoices,
    }
  }

  static computeTaxReturn(docs: TaxInvoiceInput[]): TaxReturnSummary {
    const bucketMap = new Map<number, TaxRateBucket>()

    const ensureBucket = (rate: number): TaxRateBucket => {
      const normalized = Math.round(rate)
      let b = bucketMap.get(normalized)
      if (!b) {
        b = {
          rateLabel: `%${normalized} KDV`,
          rate: normalized,
          salesBase: 0,
          salesTax: 0,
          purchaseBase: 0,
          purchaseTax: 0,
          netTax: 0,
        }
        bucketMap.set(normalized, b)
      }
      return b
    }

    // Always include standard Turkish VAT rates (1%, 10%, 20%)
    ensureBucket(20)
    ensureBucket(10)
    ensureBucket(1)

    let salesBaseTotal = 0
    let outputVatTotal = 0
    let purchaseBaseTotal = 0
    let inputVatTotal = 0
    let invoiceCount = 0
    let billCount = 0

    for (const doc of docs) {
      const base = Math.max(0, Number(doc.untaxedAmount || 0))
      const tax = Math.max(0, Number(doc.taxAmount || 0))
      const inferredRate =
        doc.taxRate !== undefined
          ? Number(doc.taxRate)
          : base > 0
            ? Math.round((tax / base) * 100)
            : 20
      const bucket = ensureBucket(inferredRate)

      if (doc.type === 'out_invoice') {
        invoiceCount++
        salesBaseTotal += base
        outputVatTotal += tax
        bucket.salesBase += base
        bucket.salesTax += tax
      } else {
        billCount++
        purchaseBaseTotal += base
        inputVatTotal += tax
        bucket.purchaseBase += base
        bucket.purchaseTax += tax
      }
    }

    const rateBuckets = Array.from(bucketMap.values())
      .map((b) => ({ ...b, netTax: b.salesTax - b.purchaseTax }))
      .sort((a, b) => b.rate - a.rate)

    const diff = outputVatTotal - inputVatTotal
    return {
      salesBaseTotal,
      outputVatTotal,
      purchaseBaseTotal,
      inputVatTotal,
      netVatPayable: diff > 0 ? diff : 0,
      netVatCarryforward: diff < 0 ? Math.abs(diff) : 0,
      rateBuckets,
      invoiceCount,
      billCount,
    }
  }
}

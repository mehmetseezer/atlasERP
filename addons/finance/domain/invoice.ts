/**
 * Fatura kuralları (Modül Kitapçığı finance, "Durum makinesi" ve iş kuralları 2, 3, 6, 7).
 * Saf TypeScript: I/O yok.
 *
 * Vergi hesabı (iş kuralı 2): satır matrahı, vergisi ve tevkifatı satırda kuruşa yuvarlanır. Vergi
 * dökümü (aynı vergi, tevkifat ve istisna kodu grubu) ve belge toplamı satırların toplamıdır, yeniden
 * yuvarlanmaz; böylece fatura, aynı satırları taşıyan siparişle kuruşu kuruşuna tutar.
 */
import { Money, Quantity, UnitPrice, computeLine, ratio, type Ratio, __ } from '@atlas/kernel'

export const QTY_SCALE = 3

export const INVOICE_TYPES = ['sale', 'purchase', 'sale_return', 'purchase_return', 'freelance', 'expense_slip'] as const
export type InvoiceType = (typeof INVOICE_TYPES)[number]
export type Direction = 'out' | 'in'
export const INVOICE_STATUSES = ['draft', 'pending_approval', 'posted', 'cancelled'] as const
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number]
export type PaymentState = 'unpaid' | 'partial' | 'paid'

/** Fatura geçişleri ("Durum makinesi"). */
export const INVOICE_ACTIONS = {
  edit: ['draft'],
  post: ['draft'],
  cancel: ['posted'],
  delete: ['draft'],
} as const satisfies Record<string, readonly InvoiceStatus[]>

export const can = <S extends string>(actions: readonly S[], status: S) => actions.includes(status)

/**
 * Türün yönü ve cari tarafı. Satış ve alış iadesi bizim düzenlediğimiz (`out`), alış ve satış
 * iadesi bize gelen (`in`) faturadır. Satış ve alış iadesi cariyi borçlandırır, alış ve satış iadesi
 * alacaklandırır.
 */
export const TYPE_INFO: Record<
  InvoiceType,
  { direction: Direction; side: 'debit' | 'credit'; taxScope: 'sale' | 'purchase'; role: 'customer' | 'supplier' }
> = {
  sale: { direction: 'out', side: 'debit', taxScope: 'sale', role: 'customer' },
  purchase_return: { direction: 'out', side: 'debit', taxScope: 'purchase', role: 'supplier' },
  purchase: { direction: 'in', side: 'credit', taxScope: 'purchase', role: 'supplier' },
  sale_return: { direction: 'in', side: 'credit', taxScope: 'sale', role: 'customer' },
  // Alış yönlü iki özel belge: serbest meslek makbuzu bize gelir, gider pusulasını biz düzenleriz.
  freelance: { direction: 'in', side: 'credit', taxScope: 'purchase', role: 'supplier' },
  expense_slip: { direction: 'in', side: 'credit', taxScope: 'purchase', role: 'supplier' },
}

/** Tedarikçiye borç doğuran belgeler; ödeme önerisi, KDV indirimi ve alış listesi bunları birlikte alır. */
export const PURCHASE_TYPES = ['purchase', 'freelance', 'expense_slip'] as const satisfies readonly InvoiceType[]
export const isPurchase = (type: InvoiceType | undefined) => (PURCHASE_TYPES as readonly unknown[]).includes(type)

export const isReturn = (type: InvoiceType) => type === 'sale_return' || type === 'purchase_return'

/** Ödeme durumu kalan tutardan türetilir ("Durum makinesi · posted"). */
export function paymentState(payable: string, residual: string): PaymentState {
  const r = Number(residual)
  if (r <= 0) return 'paid'
  return r < Number(payable) ? 'partial' : 'unpaid'
}

/** İş kuralı 6: yalnızca hiç kapatılmamış fatura iptal edilir. */
export function cancelBlocker(payable: string, residual: string): string | undefined {
  return residual === payable ? undefined : __('Faturaya tahsilat, ödeme veya iade kapatılmış; önce kapatmaları geri alın.')
}

// --- Miktar ve oranlar --------------------------------------------------------------------------

export const qty = (text: string) => Quantity.parse(text || '0', 'qty', QTY_SCALE)
export function qtyText(q: Quantity): string {
  const s = q.rescale(QTY_SCALE).toDecimalString()
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
}
export const normalizeQty = (text: string) => qtyText(qty(text.replace(',', '.')))

const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) || 1 : gcd(b, a % b))
export const reduce = (r: Ratio): Ratio => {
  const g = gcd(r.numerator, r.denominator)
  return ratio(r.numerator / g, r.denominator / g)
}
export const rateText = (r: Ratio) => `${reduce(r).numerator}/${reduce(r).denominator}`
export function parseRate(text: string): Ratio {
  const m = /^(\d+)\/(\d+)$/.exec(text)
  return m ? reduce(ratio(Number(m[1]), Number(m[2]))) : ratio(0)
}

/** "10", "2,5" → yüzde oranı (0–100, en çok 2 ondalık); geçersizse undefined. */
export function parsePercent(text: string): Ratio | undefined {
  const t = text.trim().replace(',', '.')
  if (t === '') return ratio(0)
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(t)
  if (!m) return undefined
  const frac = m[2] ?? ''
  const n = Number(`${m[1]}${frac}`)
  const d = 100 * 10 ** frac.length
  if (n > d) return undefined
  return reduce(ratio(n, d))
}

// --- Satır ve vergi dökümü ----------------------------------------------------------------------

/** Matraha eklenen vergiler; stopaj (`income_withholding`) ödenecek tutardan düşülür. */
export const ADDITIVE_TAXES = new Set(['vat', 'communication', 'accommodation', 'special_consumption', 'stamp'])
export const DEDUCTED_TAXES = new Set(['income_withholding'])

export interface LineTax {
  readonly taxId: string
  readonly type: string
  readonly gibCode: string
  readonly rate: Ratio
}

export interface InvoiceLineInput {
  readonly qty: string
  readonly unitPrice: string
  readonly discount: Ratio
  readonly taxes: readonly LineTax[]
  /** KDV tevkifatı: GİB kodu ve oranı (ör. 9/10) */
  readonly withholding?: { readonly code: string; readonly rate: Ratio } | undefined
  /** İstisna kodu: satırın KDV'si hesaplanmaz, dökümde kodla görünür */
  readonly exemptionCode?: string | undefined
}

export interface LineResult {
  readonly gross: Money
  readonly discount: Money
  readonly net: Money
  readonly tax: Money
  readonly withheld: Money
}

export interface TaxGroup {
  readonly taxId: string
  readonly type: string
  readonly gibCode: string
  readonly rate: Ratio
  readonly withholdingCode: string
  readonly withholdingRate: Ratio
  readonly exemptionCode: string
  readonly base: Money
  readonly amount: Money
  readonly withheld: Money
}

export interface InvoiceTotals {
  readonly subtotal: Money
  readonly discount: Money
  readonly tax: Money
  readonly withheld: Money
  /** Matrah + vergiler */
  readonly total: Money
  /** Tahsil edilecek / ödenecek: toplam − tevkifat − stopaj (iş kuralı 3) */
  readonly payable: Money
}

export interface InvoiceComputation {
  readonly lines: readonly LineResult[]
  readonly taxes: readonly TaxGroup[]
  readonly totals: InvoiceTotals
}

const ZERO = ratio(0)

export function computeInvoice(lines: readonly InvoiceLineInput[], currency: string): InvoiceComputation {
  const zero = Money.zero(currency)
  const bases = lines.map((l) =>
    computeLine({
      quantity: Quantity.parse(l.qty, 'qty', QTY_SCALE),
      unitPrice: UnitPrice.parse(l.unitPrice, currency),
      discount: l.discount,
      taxRate: ZERO,
    })
  )
  const groups = new Map<string, TaxGroup>()
  const lineTax = lines.map(() => zero)
  const lineWithheld = lines.map(() => zero)
  lines.forEach((l, i) => {
    const net = bases[i]!.net
    for (const t of l.taxes) {
      const vat = t.type === 'vat'
      const exemption = vat ? (l.exemptionCode ?? '') : ''
      const w = vat && !exemption && l.withholding ? l.withholding : undefined
      const amount = exemption ? zero : net.multiply(t.rate, 'half-up')
      // Tevkifat satırın KDV'si üzerinden hesaplanır; stopajın tamamı ödenecek tutardan düşülür.
      const deducted = DEDUCTED_TAXES.has(t.type)
      const withheld = deducted ? amount : w ? amount.multiply(w.rate, 'half-up') : zero
      if (!deducted) lineTax[i] = lineTax[i]!.add(amount)
      lineWithheld[i] = lineWithheld[i]!.add(withheld)
      const key = [t.taxId, exemption, w?.code ?? ''].join('|')
      const g = groups.get(key)
      groups.set(
        key,
        g
          ? { ...g, base: g.base.add(net), amount: g.amount.add(amount), withheld: g.withheld.add(withheld) }
          : {
              taxId: t.taxId,
              type: t.type,
              gibCode: t.gibCode,
              rate: reduce(t.rate),
              withholdingCode: w?.code ?? '',
              withholdingRate: w ? reduce(w.rate) : ZERO,
              exemptionCode: exemption,
              base: net,
              amount,
              withheld,
            }
      )
    }
  })
  const taxes = [...groups.values()]
  taxes.sort(
    (a, b) =>
      a.type.localeCompare(b.type) ||
      a.rate.numerator * b.rate.denominator - b.rate.numerator * a.rate.denominator ||
      a.withholdingCode.localeCompare(b.withholdingCode) ||
      a.exemptionCode.localeCompare(b.exemptionCode)
  )
  const subtotal = bases.reduce((s, b) => s.add(b.net), zero)
  const discount = bases.reduce((s, b) => s.add(b.discount), zero)
  const tax = lineTax.reduce((s, t) => s.add(t), zero)
  const withheld = lineWithheld.reduce((s, t) => s.add(t), zero)
  const total = subtotal.add(tax)
  return {
    lines: bases.map((b, i) => ({
      gross: b.gross,
      discount: b.discount,
      net: b.net,
      tax: lineTax[i]!,
      withheld: lineWithheld[i]!,
    })),
    taxes,
    totals: { subtotal, discount, tax, withheld, total, payable: total.subtract(withheld) },
  }
}

// --- Cari hareket -------------------------------------------------------------------------------

/** Cari hareket tutarları: yerel tutar borç ya da alacak tarafına, döviz tutarı ayrıca yazılır. */
export function ledgerAmounts(type: InvoiceType, payableLocal: string, reverse = false) {
  const side = TYPE_INFO[type].side
  const debitSide = reverse ? side === 'credit' : side === 'debit'
  return debitSide ? { debit: payableLocal, credit: '0.00' } : { debit: '0.00', credit: payableLocal }
}

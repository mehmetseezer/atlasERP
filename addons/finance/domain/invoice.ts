/**
 * Fatura kuralları (Modül Kitapçığı finance, "Durum makinesi" ve iş kuralları 2, 3, 6, 7).
 * Saf TypeScript: I/O yok.
 *
 * Vergi hesabı (iş kuralı 2): satır matrahı kuruşa yuvarlanır; vergi tutarı satırda değil, vergi
 * dökümünde (aynı vergi, tevkifat ve istisna kodu grubu) matrah toplamı üzerinden yuvarlanır.
 * Satırlara dağıtılan vergilerin toplamı döküme eşit olsun diye yuvarlama farkı matrahı en büyük
 * satıra yazılır. Belge toplamı ile vergi dökümü arasında fark oluşmaz.
 */
import { Money, Quantity, UnitPrice, computeLine, ratio, type Ratio } from '@atlas/kernel'

export const QTY_SCALE = 3

export const INVOICE_TYPES = ['sale', 'purchase', 'sale_return', 'purchase_return'] as const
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
}

export const isReturn = (type: InvoiceType) => type === 'sale_return' || type === 'purchase_return'

/** Ödeme durumu kalan tutardan türetilir ("Durum makinesi · posted"). */
export function paymentState(payable: string, residual: string): PaymentState {
  const r = Number(residual)
  if (r <= 0) return 'paid'
  return r < Number(payable) ? 'partial' : 'unpaid'
}

/** İş kuralı 6: yalnızca hiç kapatılmamış fatura iptal edilir. */
export function cancelBlocker(payable: string, residual: string): string | undefined {
  return residual === payable ? undefined : 'Faturaya tahsilat, ödeme veya iade kapatılmış; önce kapatmaları geri alın.'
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

interface Share {
  readonly line: number
  readonly net: Money
}

/** Grup tutarını satırlara dağıtır: satırda yuvarlanır, fark matrahı en büyük satıra yazılır. */
function distribute(total: Money, shares: readonly Share[], rate: Ratio): Map<number, Money> {
  const out = new Map<number, Money>()
  if (shares.length === 0) return out
  let sum = Money.zero(total.currency)
  let largest = shares[0]!
  for (const s of shares) {
    const v = s.net.multiply(rate, 'half-up')
    out.set(s.line, v)
    sum = sum.add(v)
    if (s.net.compare(largest.net) > 0) largest = s
  }
  const diff = total.subtract(sum)
  if (!diff.isZero()) out.set(largest.line, out.get(largest.line)!.add(diff))
  return out
}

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
  type Acc = Omit<TaxGroup, 'amount' | 'withheld'> & { shares: Share[] }
  const groups = new Map<string, Acc>()
  lines.forEach((l, i) => {
    const net = bases[i]!.net
    for (const t of l.taxes) {
      const vat = t.type === 'vat'
      const exemption = vat ? (l.exemptionCode ?? '') : ''
      const w = vat && !exemption && l.withholding ? l.withholding : undefined
      const key = [t.taxId, exemption, w?.code ?? ''].join('|')
      const g = groups.get(key) ?? {
        taxId: t.taxId,
        type: t.type,
        gibCode: t.gibCode,
        rate: reduce(t.rate),
        withholdingCode: w?.code ?? '',
        withholdingRate: w ? reduce(w.rate) : ZERO,
        exemptionCode: exemption,
        base: zero,
        shares: [],
      }
      groups.set(key, { ...g, base: g.base.add(net), shares: [...g.shares, { line: i, net }] })
    }
  })
  const lineTax = lines.map(() => zero)
  const lineWithheld = lines.map(() => zero)
  const taxes: TaxGroup[] = []
  let tax = zero
  let withheld = zero
  for (const g of groups.values()) {
    const effective = g.exemptionCode ? ZERO : g.rate
    const amount = g.base.multiply(effective, 'half-up')
    const deducted = DEDUCTED_TAXES.has(g.type)
    // Tevkifat dökümdeki KDV üzerinden; stopaj matrah üzerinden hesaplanır ve tamamı düşülür.
    const groupWithheld = deducted ? amount : amount.multiply(g.withholdingRate, 'half-up')
    if (!deducted) {
      for (const [line, v] of distribute(amount, g.shares, effective)) lineTax[line] = lineTax[line]!.add(v)
      tax = tax.add(amount)
    }
    const wRate: Ratio = deducted
      ? effective
      : ratio(effective.numerator * g.withholdingRate.numerator, effective.denominator * g.withholdingRate.denominator)
    for (const [line, v] of distribute(groupWithheld, g.shares, wRate)) lineWithheld[line] = lineWithheld[line]!.add(v)
    withheld = withheld.add(groupWithheld)
    const { shares: _shares, ...rest } = g
    taxes.push({ ...rest, amount, withheld: groupWithheld })
  }
  taxes.sort(
    (a, b) =>
      a.type.localeCompare(b.type) ||
      a.rate.numerator * b.rate.denominator - b.rate.numerator * a.rate.denominator ||
      a.withholdingCode.localeCompare(b.withholdingCode) ||
      a.exemptionCode.localeCompare(b.exemptionCode)
  )
  const subtotal = bases.reduce((s, b) => s.add(b.net), zero)
  const discount = bases.reduce((s, b) => s.add(b.discount), zero)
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

/**
 * Satış belgesi kuralları (Modül Kitapçığı sales, iş kuralları 2, 4, 7 ve "Durum makinesi").
 * Saf TypeScript: I/O yok. Tutar hesabı çekirdeğin satır kuralına (kernel computeLine) dayanır:
 * satır tutarı kuruşa yarıma yuvarlanır, KDV satır bazında hesaplanır, belge toplamı satır
 * toplamlarıdır.
 */
import {
  Money,
  Quantity,
  UnitPrice,
  ValidationError,
  computeLine,
  divideRounded,
  ratio,
  type Ratio,
  __,
} from '@atlas/kernel'

export const QTY_SCALE = 3
export const LINE_TYPES = ['product', 'section', 'note'] as const
export type LineType = (typeof LINE_TYPES)[number]

export const QUOTATION_STATUSES = ['draft', 'sent', 'won', 'lost', 'expired', 'superseded'] as const
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number]
export const ORDER_STATUSES = ['draft', 'pending_approval', 'on_hold', 'confirmed', 'done', 'cancelled'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]

/** Teklif açık mı (gönderilebilir, kazanılabilir, siparişe çevrilebilir)? Süresi dolan teklif kapanır. */
export function quotationState(status: QuotationStatus, validUntil: string, today: string): QuotationStatus {
  if ((status === 'draft' || status === 'sent') && validUntil && validUntil < today) return 'expired'
  return status
}

/** "10", "2,5", "14.5" → yüzde oranı (0–100, en çok 2 ondalık); geçersizse undefined. */
export function parsePercent(text: string): Ratio | undefined {
  const t = text.trim().replace(',', '.')
  if (t === '') return ratio(0)
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(t)
  if (!m) return undefined
  const frac = m[2] ?? ''
  const n = Number(`${m[1]}${frac}`)
  const d = 100 * 10 ** frac.length
  if (n > d) return undefined
  return ratio(n, d)
}

const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) || 1 : gcd(b, a % b))
const reduce = (r: Ratio): Ratio => {
  const g = gcd(r.numerator, r.denominator)
  return ratio(r.numerator / g, r.denominator / g)
}

/** Zincir iskonto (iş kuralı 2): %10 + %5 = 1 − 0,90 × 0,95 = %14,5. */
export function chainDiscount(discounts: readonly Ratio[]): Ratio {
  let keepN = 1
  let keepD = 1
  for (const d of discounts) {
    keepN *= d.denominator - d.numerator
    keepD *= d.denominator
    const g = gcd(keepN, keepD)
    keepN /= g
    keepD /= g
  }
  return reduce(ratio(keepD - keepN, keepD))
}

/** Oranı yüzde metnine çevirir: 29/200 → "14.5". */
export function percentText(r: Ratio): string {
  const scaled = divideRounded(BigInt(r.numerator) * 10000n, BigInt(r.denominator), 'half-up')
  const int = scaled / 100n
  const frac = (scaled % 100n).toString().padStart(2, '0').replace(/0+$/, '')
  return frac ? `${int}.${frac}` : `${int}`
}

/** "0.2" ya da "1/5" biçimindeki oran metnini okur (satırda saklanan KDV/tevkifat oranı). */
export function parseRate(text: string): Ratio {
  const slash = /^(\d+)\/(\d+)$/.exec(text)
  if (slash) return ratio(Number(slash[1]), Number(slash[2]))
  const m = /^(\d+)(?:\.(\d+))?$/.exec(text.trim() || '0')
  if (!m) return ratio(0)
  const frac = m[2] ?? ''
  return reduce(ratio(Number(`${m[1]}${frac}`), 10 ** frac.length))
}
export const rateText = (r: Ratio) => `${r.numerator}/${r.denominator}`

export interface SalesLineInput {
  readonly qty: string
  readonly unitPrice: string
  readonly currency: string
  readonly discounts: readonly Ratio[]
  readonly taxRate: Ratio
  readonly withholding: Ratio
  /** Birim fiyat KDV dahil mi (KDV dahil fiyat listesinden gelen fiyat) */
  readonly includesTax: boolean
}

export interface SalesLineAmounts {
  readonly gross: Money
  readonly discount: Money
  readonly net: Money
  readonly tax: Money
  readonly withheld: Money
  /** Ödenecek: matrah + KDV − tevkifat */
  readonly total: Money
}

/**
 * Satır tutarı. KDV dahil fiyatta önce KDV dahil satır tutarı bulunur, sonra satır bazında KDV
 * hariç tutara geri çevrilir ve yuvarlanır (product iş kuralı 7). KDV, faturadaki gibi matrah × oran'dır;
 * bu yüzden satır toplamı KDV dahil fiyattan bir kuruş farklı olabilir ama faturasıyla aynıdır.
 */
export function computeSalesLine(input: SalesLineInput): SalesLineAmounts {
  const quantity = Quantity.parse(input.qty, 'qty', QTY_SCALE)
  const unitPrice = UnitPrice.parse(input.unitPrice, input.currency)
  const discount = chainDiscount(input.discounts)
  if (!input.includesTax) {
    const a = computeLine({ quantity, unitPrice, discount, taxRate: input.taxRate, withholding: input.withholding })
    return { gross: a.gross, discount: a.discount, net: a.net, tax: a.tax, withheld: a.withheld, total: a.payable }
  }
  const inc = computeLine({ quantity, unitPrice, discount, taxRate: ratio(0) })
  const back = (m: Money) =>
    Money.of(
      Number(
        divideRounded(
          BigInt(m.amount) * BigInt(input.taxRate.denominator),
          BigInt(input.taxRate.denominator + input.taxRate.numerator),
          'half-up'
        )
      ),
      input.currency
    )
  const net = back(inc.net)
  const gross = back(inc.gross)
  const tax = net.multiply(input.taxRate, 'half-up')
  const withheld = tax.multiply(input.withholding, 'half-up')
  return { gross, discount: gross.subtract(net), net, tax, withheld, total: net.add(tax).subtract(withheld) }
}

/** Birim fiyatı yerel para birimi üzerinden başka para birimine çevirir (4 ondalık); kurlar 1 birimin yerel karşılığıdır. */
export function convertUnitPrice(price: string, fromRate: string, toRate: string): string {
  const scaled = (text: string, scale: number) => BigInt(Quantity.parse(text, 'x', scale).value)
  const to = scaled(toRate, 6)
  if (to <= 0n) throw new ValidationError(__('Kur pozitif olmalı.'), [])
  const value = divideRounded(scaled(price, 4) * scaled(fromRate, 6), to, 'half-up')
  return `${value / 10000n}.${(value % 10000n).toString().padStart(4, '0')}`
}

export interface DocumentTotals {
  readonly subtotal: Money
  readonly discount: Money
  readonly tax: Money
  readonly withheld: Money
  readonly total: Money
}

/** Belge toplamı: satır tutarlarının toplamı (yeniden yuvarlama yok). */
export function sumSalesLines(lines: readonly SalesLineAmounts[], currency: string): DocumentTotals {
  const zero = Money.zero(currency)
  return lines.reduce<DocumentTotals>(
    (t, l) => ({
      subtotal: t.subtotal.add(l.net),
      discount: t.discount.add(l.discount),
      tax: t.tax.add(l.tax),
      withheld: t.withheld.add(l.withheld),
      total: t.total.add(l.total),
    }),
    { subtotal: zero, discount: zero, tax: zero, withheld: zero, total: zero }
  )
}

/** Teklif geçişleri. */
export const QUOTATION_ACTIONS = {
  send: ['draft', 'sent'],
  revise: ['sent', 'expired'],
  won: ['draft', 'sent'],
  lost: ['draft', 'sent'],
  /** Kazanıldı işaretlenmiş ama siparişi açılmamış teklif de çevrilir. */
  confirm: ['draft', 'sent', 'won'],
  edit: ['draft', 'sent'],
} as const satisfies Record<string, readonly QuotationStatus[]>

/** Sipariş geçişleri. */
export const ORDER_ACTIONS = {
  edit: ['draft'],
  confirm: ['draft'],
  cancel: ['draft', 'on_hold', 'confirmed', 'pending_approval'],
  close: ['confirmed'],
  delete: ['draft', 'cancelled'],
} as const satisfies Record<string, readonly OrderStatus[]>

export function can<S extends string>(actions: readonly S[], status: S): boolean {
  return actions.includes(status)
}

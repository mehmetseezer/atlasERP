/**
 * Satın alma kuralları (Modül Kitapçığı 15.5 "Durum makinesi", 15.6 iş kuralları 1, 5, 9).
 * Saf TypeScript: I/O yok. Satır tutarı çekirdeğin satır kuralına (kernel computeLine) dayanır:
 * satır tutarı kuruşa yarıma yuvarlanır, KDV satır bazında hesaplanır, belge toplamı satır
 * toplamlarıdır.
 */
import { Money, Quantity, UnitPrice, computeLine, divideRounded, ratio, type Ratio, __ } from '@atlas/kernel'

export const QTY_SCALE = 3

export const ORDER_STATUSES = ['draft', 'pending_approval', 'confirmed', 'done', 'cancelled'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]
export type ReceiptStatus = 'none' | 'partial' | 'full'
export type BillPolicy = 'received' | 'ordered'
export type PriceSource = 'manual' | 'supplier_price' | 'agreement' | 'last_purchase'

/** Sipariş geçişleri (15.5). */
export const ORDER_ACTIONS = {
  edit: ['draft'],
  confirm: ['draft'],
  cancel: ['draft', 'pending_approval', 'confirmed'],
  close: ['confirmed'],
  delete: ['draft', 'cancelled'],
} as const satisfies Record<string, readonly OrderStatus[]>

export function can<S extends string>(actions: readonly S[], status: S): boolean {
  return actions.includes(status)
}

// --- Miktar ------------------------------------------------------------------------------------

export const qty = (text: string) => Quantity.parse(text || '0', 'qty', QTY_SCALE)
/** Miktarı en sade ondalık metinle yazar: 3.000 → "3", 2.500 → "2.5". */
export function qtyText(q: Quantity): string {
  const s = q.rescale(QTY_SCALE).toDecimalString()
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
}
export const normalizeQty = (text: string) => qtyText(qty(text.replace(',', '.')))
export const sumQty = (values: readonly string[]) => qtyText(values.reduce((s, v) => s.add(qty(v)), qty('0')))

// --- Oranlar -----------------------------------------------------------------------------------

const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) || 1 : gcd(b, a % b))
const reduce = (r: Ratio): Ratio => {
  const g = gcd(r.numerator, r.denominator)
  return ratio(r.numerator / g, r.denominator / g)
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
  return reduce(ratio(n, d))
}

/** "1/5" ya da "0.2" biçimindeki oran metnini okur (satırda saklanan KDV/tevkifat oranı). */
export function parseRate(text: string): Ratio {
  const slash = /^(\d+)\/(\d+)$/.exec(text)
  if (slash) return reduce(ratio(Number(slash[1]), Number(slash[2])))
  const m = /^(\d+)(?:\.(\d+))?$/.exec(text.trim() || '0')
  if (!m) return ratio(0)
  const frac = m[2] ?? ''
  return reduce(ratio(Number(`${m[1]}${frac}`), 10 ** frac.length))
}
export const rateText = (r: Ratio) => `${r.numerator}/${r.denominator}`
export const addRate = (a: Ratio, b: Ratio): Ratio =>
  reduce(ratio(a.numerator * b.denominator + b.numerator * a.denominator, a.denominator * b.denominator))

/** Oranı yüzde metnine çevirir: 29/200 → "14.5". */
export function percentText(r: Ratio): string {
  const scaled = divideRounded(BigInt(r.numerator) * 10000n, BigInt(r.denominator), 'half-up')
  const int = scaled / 100n
  const frac = (scaled % 100n).toString().padStart(2, '0').replace(/0+$/, '')
  return frac ? `${int}.${frac}` : `${int}`
}

// --- Satır tutarı ------------------------------------------------------------------------------

export interface PurchaseLineInput {
  readonly qty: string
  readonly unitPrice: string
  readonly currency: string
  readonly discount: Ratio
  readonly taxRate: Ratio
  /** Alıcı tevkifatı (15.13): tedarikçiye KDV'nin bu oranı ödenmez, alıcı beyan eder */
  readonly withholding: Ratio
}

export interface PurchaseLineAmounts {
  readonly gross: Money
  readonly discount: Money
  readonly net: Money
  readonly tax: Money
  readonly withheld: Money
  /** Tedarikçiye ödenecek: matrah + KDV − tevkifat */
  readonly total: Money
}

export function computePurchaseLine(input: PurchaseLineInput): PurchaseLineAmounts {
  const a = computeLine({
    quantity: Quantity.parse(input.qty, 'qty', QTY_SCALE),
    unitPrice: UnitPrice.parse(input.unitPrice, input.currency),
    discount: input.discount,
    taxRate: input.taxRate,
    withholding: input.withholding,
  })
  return { gross: a.gross, discount: a.discount, net: a.net, tax: a.tax, withheld: a.withheld, total: a.payable }
}

export interface DocumentTotals {
  readonly subtotal: Money
  readonly discount: Money
  readonly tax: Money
  readonly withheld: Money
  readonly total: Money
}

export function sumPurchaseLines(lines: readonly PurchaseLineAmounts[], currency: string): DocumentTotals {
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

// --- Varsayılan fiyat (iş kuralı 1) ------------------------------------------------------------

export interface SupplierPriceCandidate {
  readonly id: string
  readonly minQty: string
  readonly unitPrice: string
  readonly currencyCode: string
  readonly validFrom: string
  readonly validTo: string
  readonly isPreferred: boolean
  readonly leadDays: number | null
  readonly supplierProductCode: string
}

/**
 * Tedarikçinin bu varyant için geçerli fiyatı: belge para biriminde, tarihi kapsayan, en az
 * miktarı sipariş miktarını aşmayan kayıtlar içinden önce tercihli, sonra en yüksek kademe (en
 * büyük `minQty`), sonra en yeni başlangıç tarihi seçilir.
 */
export function pickSupplierPrice<T extends SupplierPriceCandidate>(
  prices: readonly T[],
  at: { qty: string; date: string; currency: string }
): T | undefined {
  const wanted = qty(at.qty)
  const fits = prices.filter(
    (p) =>
      p.currencyCode === at.currency &&
      (!p.validFrom || p.validFrom <= at.date) &&
      (!p.validTo || p.validTo >= at.date) &&
      qty(p.minQty).compare(wanted) <= 0
  )
  return [...fits].sort(
    (a, b) =>
      Number(b.isPreferred) - Number(a.isPreferred) ||
      qty(b.minQty).compare(qty(a.minQty)) ||
      (b.validFrom || '').localeCompare(a.validFrom || '')
  )[0]
}

export interface PriceChoice {
  readonly price: string
  readonly source: PriceSource
}

/**
 * İş kuralı 1: tedarikçi fiyatı → çerçeve sözleşme fiyatı → son alış fiyatı. Sözleşme varsa
 * sözleşme fiyatı önceliklidir. Hiçbiri yoksa `undefined` (fiyat elle girilmelidir).
 */
export function choosePrice(input: {
  agreement?: string | undefined
  supplier?: string | undefined
  last?: string | undefined
}): PriceChoice | undefined {
  if (input.agreement) return { price: input.agreement, source: 'agreement' }
  if (input.supplier) return { price: input.supplier, source: 'supplier_price' }
  if (input.last) return { price: input.last, source: 'last_purchase' }
  return undefined
}

// --- Kabul ve fatura durumu --------------------------------------------------------------------

export interface ReceivableLine {
  readonly qtyOrdered: string
  readonly qtyReceived: string
  readonly qtyBilled: string
  /** İade edilip iade faturası kesilmemiş miktar: faturası beklenmez */
  readonly qtyWaived?: string
}

export function receiptStatusOf(lines: readonly ReceivableLine[]): ReceiptStatus {
  const received = lines.filter((l) => !qty(l.qtyReceived).isZero())
  if (received.length === 0) return 'none'
  return lines.every((l) => qty(l.qtyReceived).compare(qty(l.qtyOrdered)) >= 0) ? 'full' : 'partial'
}

/** Fatura durumu: faturalanması beklenen miktar politika ile belirlenir (kabul veya sipariş). */
export function billStatusOf(lines: readonly ReceivableLine[], policy: BillPolicy): ReceiptStatus {
  const billed = lines.filter((l) => !qty(l.qtyBilled).isZero())
  if (billed.length === 0) return 'none'
  return lines.every(
    (l) =>
      qty(l.qtyBilled)
        .add(qty(l.qtyWaived ?? '0'))
        .compare(qty(policy === 'ordered' ? l.qtyOrdered : l.qtyReceived)) >= 0
  ) && receiptStatusOf(lines) !== 'partial'
    ? 'full'
    : 'partial'
}

/** Kabul veya fatura başlamış sipariş iptal edilemez (15.5 "kabul/fatura yoksa"). */
export function cancelBlocker(lines: readonly ReceivableLine[]): string | undefined {
  if (lines.some((l) => !qty(l.qtyReceived).isZero())) return __('Mal kabulü yapılmış sipariş iptal edilemez; kapatın.')
  if (lines.some((l) => !qty(l.qtyBilled).isZero())) return __('Faturalanmış sipariş iptal edilemez; kapatın.')
  return undefined
}

/**
 * İş kuralı 5: kabul edilen miktar sipariş miktarını tolerans (%x) dışında aşamaz. Tolerans
 * sipariş miktarının yüzdesidir; izin verilen üst sınır döner.
 */
export function receiptLimit(ordered: string, tolerance: Ratio): string {
  return qtyText(qty(ordered).add(qty(ordered).multiply(tolerance, 'down')))
}

// --- Üçlü eşleştirme (iş kuralı 6) -------------------------------------------------------------

const PRICE_SCALE = 4
const dec = (text: string) => Quantity.parse((text || '0').replace(',', '.'), 'price', PRICE_SCALE)
const decText = (q: Quantity) => q.rescale(PRICE_SCALE).toDecimalString()

/** İskonto sonrası birim fiyat (ölçek 4): satır matrahı / sipariş miktarı. */
export function netUnitPrice(lineSubtotal: string, qtyOrdered: string): string {
  const q = qty(qtyOrdered)
  if (q.isZero()) return '0.0000'
  const [int, frac = ''] = lineSubtotal.split('.')
  const minor = BigInt(`${int}${frac.padEnd(2, '0').slice(0, 2)}`)
  // tutar (ölçek 2) → birim (ölçek 4): × 10^2; miktar ölçek 3 → × 10^3
  const scaled = divideRounded(minor * 100n * 1000n, BigInt(q.rescale(3).value), 'half-up')
  const neg = scaled < 0n
  const abs = neg ? -scaled : scaled
  return `${neg ? '-' : ''}${abs / 10000n}.${(abs % 10000n).toString().padStart(4, '0')}`
}

/**
 * Fiyat farkı toleransı: fark yüzde toleransı veya (tanımlıysa) birim tutar toleransı içindeyse
 * otomatik kabul edilir. İkisi de sıfırsa her fark eşleştirme farkıdır.
 */
export function priceWithinTolerance(expected: string, actual: string, percent: Ratio, amount: string): boolean {
  const e = dec(expected)
  const a = dec(actual)
  const diff = a.compare(e) >= 0 ? a.subtract(e) : e.subtract(a)
  if (diff.isZero()) return true
  if (diff.compare(e.multiply(percent, 'down')) <= 0 && !e.multiply(percent, 'down').isZero()) return true
  const limit = dec(amount)
  return !limit.isZero() && diff.compare(limit) <= 0
}

/** Faturalanabilecek en çok miktar: kabul politikasında kabul edilen, sipariş politikasında sipariş miktarı. */
export const billLimit = (policy: BillPolicy, l: { qtyOrdered: string; qtyReceived: string }) =>
  policy === 'ordered' ? l.qtyOrdered : l.qtyReceived

/**
 * Siparişten alış faturasına aktarılacak miktar; eksi çıkmaz. Kapatılan siparişte gelmeyecek miktar
 * iptal edildiğinden sipariş politikasında da yalnızca kabul edilen faturalanır.
 */
export function billableQty(status: string, policy: BillPolicy, l: ReceivableLine): string {
  const rest = qty(billLimit(status === 'done' ? 'received' : policy, l))
    .subtract(qty(l.qtyBilled))
    .subtract(qty(l.qtyWaived ?? '0'))
  return rest.isNegative() ? '0' : qtyText(rest)
}

/** İade edilen miktarın iade faturası kesilmemiş kısmı. */
export function waivedQty(returned: string, credited: string): string {
  const rest = qty(returned).subtract(qty(credited))
  return rest.isNegative() ? '0' : qtyText(rest)
}

/**
 * İade faturası gereken toplam miktar: faturalanan, iadeden sonra faturalanması gerekeni aşıyorsa
 * aşan kısım. Faturası gelmeden iade edilen mal için iade faturası kesilmez.
 */
export function creditableQty(status: string, policy: BillPolicy, l: ReceivableLine, returned: string): string {
  const due = qty(billLimit(status === 'done' ? 'received' : policy, l)).subtract(qty(returned))
  const over = qty(l.qtyBilled).subtract(due.isNegative() ? qty('0') : due)
  if (over.isNegative()) return '0'
  return qtyText(over.compare(qty(returned)) > 0 ? qty(returned) : over)
}

/** Birim fiyatı yerel paraya çevirir: kur "1 birimin TL karşılığı" (6 ondalık). */
export function unitPriceToLocal(price: string, rate: string): string {
  const p = dec(price)
  const [ri, rf = ''] = rate.split('.')
  const r = BigInt(`${ri}${rf.padEnd(6, '0').slice(0, 6)}`)
  const v = divideRounded(BigInt(p.value) * r, 1000000n, 'half-up')
  return `${v / 10000n}.${(v % 10000n).toString().padStart(4, '0')}`
}

export const priceText = (text: string) => decText(dec(text))

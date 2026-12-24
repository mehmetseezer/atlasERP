/**
 * Sevk, fatura ve kredi kuralları (Modül Kitapçığı sales, iş kuralları 3, 5, 7, 8, 9). Saf
 * fonksiyonlar: miktarlar metin ondalık olarak gelir, QTY_SCALE ölçeğinde hesaplanır.
 */
import { Money, Quantity, divideRounded, type Ratio } from '@atlas/kernel'
import { QTY_SCALE, chainDiscount, parsePercent, percentText } from './sales.ts'

export type DeliveryStatus = 'none' | 'partial' | 'full'
export type InvoiceStatus = 'none' | 'to_invoice' | 'partial' | 'full'
export type InvoicePolicy = 'ordered' | 'delivered'

export interface FulfilmentLine {
  readonly qty: string
  readonly qtyDelivered: string
  readonly qtyInvoiced: string
  /** İade edilip iade faturası kesilmemiş miktar: faturalanması gerekmez */
  readonly qtyWaived?: string
}

export const qty = (text: string) => Quantity.parse(text || '0', 'u', QTY_SCALE)
export const qtyText = (q: Quantity) => {
  const t = q.toDecimalString()
  return t.includes('.') ? t.replace(/\.?0+$/, '') : t
}

/** Teslim durumu: hiç sevk yoksa none, tüm satırlar tamamsa full. */
export function deliveryStatusOf(lines: readonly FulfilmentLine[]): DeliveryStatus {
  if (lines.length === 0) return 'none'
  const done = lines.filter((l) => qty(l.qtyDelivered).compare(qty(l.qty)) >= 0).length
  if (done === lines.length) return 'full'
  return lines.some((l) => !qty(l.qtyDelivered).isZero()) ? 'partial' : 'none'
}

/** İş kuralı 8: faturalanabilir miktar politikaya göre; eksi çıkmaz. */
export function invoiceableQty(line: FulfilmentLine, policy: InvoicePolicy): Quantity {
  const base = policy === 'delivered' ? qty(line.qtyDelivered) : qty(line.qty)
  const rest = base.subtract(qty(line.qtyInvoiced)).subtract(qty(line.qtyWaived ?? '0'))
  return rest.isNegative() ? qty('0') : rest
}

/**
 * Kapatılan siparişte kalan miktar iptal edilmiştir (iş kuralı 9): sipariş politikasında bile
 * yalnızca sevk edilen faturalanır.
 */
export const effectiveInvoicePolicy = (status: string, policy: InvoicePolicy): InvoicePolicy =>
  status === 'done' ? 'delivered' : policy

/**
 * Sipariş satırının fatura fiyatı. Finance satırı KDV hariç birim fiyat ve tek iskonto yüzdesi (en
 * çok 2 ondalık) ister: zincir iskonto bu biçime tam çevrilebiliyorsa olduğu gibi aktarılır; çevrilemiyorsa
 * ya da fiyat KDV dahilse satır matrahından bulunan net birim fiyat (4 ondalık) iskontosuz aktarılır.
 */
export function invoicePrice(line: {
  readonly qty: string
  readonly unitPrice: string
  readonly discounts: readonly string[]
  readonly includesTax: boolean
  readonly subtotal: string
}): { unitPrice: string; discount: string } {
  const discount = lineDiscount(line.discounts)
  if (!line.includesTax && (BigInt(discount.numerator) * 10000n) % BigInt(discount.denominator) === 0n)
    return { unitPrice: line.unitPrice, discount: percentText(discount) }
  const [int, frac = ''] = line.subtotal.split('.')
  const scaled = divideRounded(
    BigInt(`${int}${frac}`) * 10n ** BigInt(4 + QTY_SCALE),
    BigInt(qty(line.qty).rescale(QTY_SCALE).value) * 10n ** BigInt(frac.length),
    'half-up'
  )
  return { unitPrice: `${scaled / 10000n}.${(scaled % 10000n).toString().padStart(4, '0')}`, discount: '0' }
}

/**
 * Henüz faturalanmamış sevkler (irsaliye bilgisi, VUK 231/5): faturalanan miktar satır bazında en
 * eski sevkten düşülür, artanı olan sevkler döner. Sevkler eskiden yeniye sıralı gelir.
 */
export function uninvoicedDeliveries<
  T extends { readonly documentId: string; readonly lineId: string; readonly qty: string },
>(deliveries: readonly T[], invoiced: ReadonlyMap<string, string>): T[] {
  const left = new Map([...invoiced].map(([id, q]) => [id, qty(q)]))
  const open = new Map<string, T>()
  for (const d of deliveries) {
    const used = left.get(d.lineId) ?? qty('0')
    const rest = qty(d.qty).subtract(used)
    if (rest.isNegative() || rest.isZero()) {
      left.set(d.lineId, used.subtract(qty(d.qty)))
      continue
    }
    left.set(d.lineId, qty('0'))
    if (!open.has(d.documentId)) open.set(d.documentId, d)
  }
  return [...open.values()]
}

export function invoiceStatusOf(lines: readonly FulfilmentLine[], policy: InvoicePolicy): InvoiceStatus {
  if (lines.length === 0) return 'none'
  if (
    lines.every(
      (l) =>
        qty(l.qtyInvoiced)
          .add(qty(l.qtyWaived ?? '0'))
          .compare(qty(l.qty)) >= 0
    )
  )
    return 'full'
  if (lines.some((l) => !qty(l.qtyInvoiced).isZero())) return 'partial'
  return lines.some((l) => !invoiceableQty(l, policy).isZero()) ? 'to_invoice' : 'none'
}

/**
 * İş kuralı 7: sevk edilen miktar sipariş miktarını tolerans kadar aşabilir. Aşan kısım
 * döner (etkinlik akışına yazılır); tolerans da aşılırsa `allowed: false`.
 */
export function deliveryOverrun(
  ordered: string,
  delivered: string,
  tolerance: Ratio
): { allowed: boolean; over: string } {
  const o = qty(ordered)
  const over = qty(delivered).subtract(o)
  if (over.isNegative() || over.isZero()) return { allowed: true, over: '0' }
  const limit = o.multiply(tolerance)
  return { allowed: over.compare(limit) <= 0, over: qtyText(over) }
}

/** Satırın etkin zincir iskontosu (% metin, 2 ondalık). */
export function lineDiscount(discounts: readonly string[]): Ratio {
  return chainDiscount(discounts.map((d) => parsePercent(d) ?? parsePercent('0')!))
}

/** İş kuralı 3: en yüksek satır iskontosu üst sınırı aşıyor mu? Sınır yoksa aşılmaz. */
export function exceedsMaxDiscount(lineDiscounts: readonly Ratio[], max: Ratio | undefined): boolean {
  if (!max) return false
  return lineDiscounts.some((d) => d.numerator * max.denominator > max.numerator * d.denominator)
}

/**
 * Liste fiyatının altına inilerek verilen indirim de iskontodur (iş kuralı 3): net birim fiyat,
 * liste fiyatına üst sınır kadar iskonto uygulanmış fiyatın altında mı?
 */
export function belowListLimit(
  line: { readonly listPrice: string | null; readonly unitPrice: string; readonly discount: Ratio },
  max: Ratio | undefined
): boolean {
  if (!max || !line.listPrice) return false
  const price = (text: string) => BigInt(Quantity.parse(text, 'price', 4).value)
  const list = price(line.listPrice)
  const unit = price(line.unitPrice)
  if (list <= 0n || unit >= list) return false
  const kept = (r: Ratio) => BigInt(r.denominator) - BigInt(r.numerator)
  return unit * kept(line.discount) * BigInt(max.denominator) < list * kept(max) * BigInt(line.discount.denominator)
}

/** Satır toplamının henüz faturalanmamış payı (iş kuralı 5; faturalanan kısım açık bakiyededir). */
export function uninvoicedShare(line: FulfilmentLine & { readonly total: Money }): Money {
  const ordered = BigInt(qty(line.qty).value)
  const rest = ordered - BigInt(qty(line.qtyInvoiced).value)
  if (ordered <= 0n || rest <= 0n) return Money.zero(line.total.currency)
  return Money.of(Number(divideRounded(BigInt(line.total.amount) * rest, ordered, 'half-up')), line.total.currency)
}

/** İş kuralı 8: fatura kesinleşirken satırın toplam faturalanabilir miktarı (fazla sevk dahil). */
export function invoiceLimit(line: FulfilmentLine, policy: InvoicePolicy): Quantity {
  const delivered = qty(line.qtyDelivered)
  const ordered = qty(line.qty)
  const limit = policy === 'delivered' || delivered.compare(ordered) > 0 ? delivered : ordered
  const rest = limit.subtract(qty(line.qtyWaived ?? '0'))
  return rest.isNegative() ? qty('0') : rest
}

/** Bedeli iade edilecek (alacaklandırılacak) iadelerden iade faturası kesilmemiş kısım. */
export function waivedQty(returned: string, credited: string): string {
  const rest = qty(returned).subtract(qty(credited))
  return rest.isNegative() ? '0' : qtyText(rest)
}

/**
 * İade faturası gereken toplam miktar: faturalanan, iadeden sonra faturalanması gerekeni aşıyorsa
 * aşan kısım. Faturalanmadan geri gelen mal için iade faturası kesilmez.
 */
export function creditableQty(line: FulfilmentLine, returned: string, policy: InvoicePolicy): string {
  const due = invoiceLimit({ ...line, qtyWaived: returned }, policy)
  const over = qty(line.qtyInvoiced).subtract(due)
  if (over.isNegative()) return '0'
  return qtyText(over.compare(qty(returned)) > 0 ? qty(returned) : over)
}

export type CreditMode = 'off' | 'warn' | 'block'
export interface CreditInput {
  readonly mode: CreditMode
  /** Kredi limiti yerel para biriminde; tanımsızsa kontrol yapılmaz. */
  readonly limit: Money | null
  /** Açık bakiye (finance) + onaylı ama faturalanmamış siparişler. */
  readonly exposure: Money
  readonly order: Money
}
export interface CreditDecision {
  readonly result: 'ok' | 'warn' | 'hold'
  readonly total: Money
  readonly over: Money | null
}

/** İş kuralı 5: açık risk + bu sipariş > limit ise uyar ya da beklet. */
export function creditDecision(input: CreditInput): CreditDecision {
  const total = input.exposure.add(input.order)
  if (input.mode === 'off' || !input.limit || total.compare(input.limit) <= 0)
    return { result: 'ok', total, over: null }
  return { result: input.mode === 'warn' ? 'warn' : 'hold', total, over: total.subtract(input.limit) }
}

/**
 * Sevk, fatura ve kredi kuralları (Modül Kitapçığı sales, iş kuralları 3, 5, 7, 8, 9). Saf
 * fonksiyonlar: miktarlar metin ondalık olarak gelir, QTY_SCALE ölçeğinde hesaplanır.
 */
import { Money, Quantity, type Ratio } from '@atlas/kernel'
import { QTY_SCALE, chainDiscount, parsePercent } from './sales.ts'

export type DeliveryStatus = 'none' | 'partial' | 'full'
export type InvoiceStatus = 'none' | 'to_invoice' | 'partial' | 'full'
export type InvoicePolicy = 'ordered' | 'delivered'

export interface FulfilmentLine {
  readonly qty: string
  readonly qtyDelivered: string
  readonly qtyInvoiced: string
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
  const rest = base.subtract(qty(line.qtyInvoiced))
  return rest.isNegative() ? qty('0') : rest
}

export function invoiceStatusOf(lines: readonly FulfilmentLine[], policy: InvoicePolicy): InvoiceStatus {
  if (lines.length === 0) return 'none'
  if (lines.every((l) => qty(l.qtyInvoiced).compare(qty(l.qty)) >= 0)) return 'full'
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

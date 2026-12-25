/**
 * Fiş hesabı: perakendede fiyat KDV dahildir; satır tutarı KDV dahil yuvarlanır, matrah ve KDV ondan ayrılır. Böylece
 * müşterinin ödediği tutar her zaman etiket fiyatı × miktardır. Saf TypeScript: I/O yok.
 */
import { Money, Quantity, UnitPrice, computeLine, ratio, type Ratio } from '@atlas/kernel'
import { CURRENCY, ZERO, money, text } from './money.ts'

export interface LineTerms {
  readonly qty: string
  /** KDV dahil birim fiyat, en çok 2 basamak */
  readonly unitPrice: string
  /** Yüzde, en çok 2 basamak */
  readonly discountRate: string
  /** "1/5" */
  readonly taxRate: string
}
export interface LineTotals {
  /** İskonto öncesi, KDV dahil */
  readonly gross: string
  /** KDV dahil iskonto */
  readonly discount: string
  /** Ödenen, KDV dahil */
  readonly total: string
  readonly net: string
  readonly tax: string
}

export function parseRate(value: string): Ratio {
  const [n, d] = value.split('/').map(Number)
  return ratio(n ?? 0, d || 1)
}
export const rateText = (r: Ratio): string => `${r.numerator}/${r.denominator}`
/** "%20" */
export const ratePercent = (value: string): string => {
  const r = parseRate(value)
  return `%${((r.numerator * 100) / r.denominator).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}`
}
/** "12,5" → 1250/10000 */
export const percentRatio = (percent: string): Ratio => ratio(Number(Money.parse(percent || '0', CURRENCY).amount), 10_000)

/** KDV dahil tutarı matrah ve KDV'ye ayırır. */
export function splitTax(total: Money, rate: string): { net: Money; tax: Money } {
  const r = parseRate(rate)
  const net = total.multiply(ratio(r.denominator, r.denominator + r.numerator))
  return { net, tax: total.subtract(net) }
}

/** Fiyat listesindeki fiyat; KDV hariç listede KDV eklenir ve kuruşa yuvarlanır. */
export function shelfPrice(price: string, includesTax: boolean, rate: string): string {
  const [whole = '0', fraction = ''] = price.split('.')
  // Liste fiyatı 4 basamaklıdır; tek seferde yuvarlanır.
  const minor = BigInt(whole + fraction.padEnd(4, '0').slice(0, 4))
  const r = parseRate(rate)
  const n = includesTax ? 1n : BigInt(r.denominator + r.numerator)
  const d = 100n * (includesTax ? 1n : BigInt(r.denominator))
  return text(Money.of(Number((minor * n * 2n + d) / (d * 2n)), CURRENCY))
}

export function lineTotals(line: LineTerms): LineTotals {
  const amounts = computeLine({
    quantity: Quantity.parse(line.qty, 'C62', 3),
    unitPrice: UnitPrice.parse(line.unitPrice, CURRENCY),
    discount: percentRatio(line.discountRate),
    taxRate: ratio(0),
  })
  const { net, tax } = splitTax(amounts.net, line.taxRate)
  return { gross: text(amounts.gross), discount: text(amounts.discount), total: text(amounts.net), net: text(net), tax: text(tax) }
}

export interface ReceiptTotals {
  readonly subtotal: string
  readonly discount: string
  readonly tax: string
  readonly total: string
}
export function receiptTotals(lines: ReadonlyArray<Pick<LineTotals, 'net' | 'discount' | 'tax' | 'total'>>): ReceiptTotals {
  const add = (key: 'net' | 'discount' | 'tax' | 'total') => text(lines.reduce((s, l) => s.add(money(l[key])), ZERO))
  return { subtotal: add('net'), discount: add('discount'), tax: add('tax'), total: add('total') }
}

/**
 * İade tutarı: satırın ödenen tutarının miktara düşen payı. Önceki iadeler çıkarılır; son iade kalanı alır, böylece
 * parça parça iadelerin toplamı satışı kuruşu kuruşuna tutar.
 */
export function refundOf(sold: { readonly qty: string; readonly total: string }, returned: { readonly qty: string; readonly total: string }, qty: string): string {
  const scaled = (v: string) => Quantity.parse(v, 'C62', 3).value
  const upTo = scaled(returned.qty) + scaled(qty)
  return text(money(sold.total).multiply(ratio(upTo, scaled(sold.qty))).subtract(money(returned.total)))
}

/**
 * Toplu faturanın satırları: finans KDV'yi satır matrahı üzerinden hesaplayıp yuvarlar. Matrahlar öyle seçilir ki matrah +
 * KDV, kasadan geçen KDV dahil toplamı kuruşu kuruşuna versin; tek satırla tutmuyorsa tutar iki satıra bölünür.
 */
export function invoiceNets(total: string, rate: string): string[] {
  const target = money(total)
  const r = parseRate(rate)
  const withTax = (net: Money) => net.add(net.multiply(r))
  const net = splitTax(target, rate).net
  if (withTax(net).equals(target)) return [text(net)]
  for (const drift of [0, -1, 1])
    for (let part = 1; part <= 100; part++) {
      const first = Money.of(part, CURRENCY)
      const second = net.add(Money.of(drift, CURRENCY)).subtract(first)
      if (!second.isNegative() && !second.isZero() && withTax(first).add(withTax(second)).equals(target)) return [text(second), text(first)]
    }
  return [text(net)]
}

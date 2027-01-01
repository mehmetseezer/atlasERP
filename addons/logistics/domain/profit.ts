/** Sefer kârı ve maliyetin işlere dağıtılması. Saf TypeScript, I/O yok. Tutarlar KDV hariç TL'dir. */
import { Money } from '@atlas/kernel'

export const CURRENCY = 'TRY'
const tl = (value: string | null | undefined) => Money.parse(value || '0', CURRENCY)
const sum = (values: ReadonlyArray<string | null>) => values.reduce((total, v) => total.add(tl(v)), Money.zero(CURRENCY))

export interface TripResult {
  readonly revenue: string
  readonly cost: string
  readonly profit: string
  /** İşlerin sırasıyla maliyet payı ve kârı; toplamları seferinkine eşittir */
  readonly shares: ReadonlyArray<{ readonly cost: string; readonly profit: string }>
}

/**
 * Maliyet = nakliyeciyle anlaşılan + giderler. İşlere satış tutarı oranında bölünür; fiyatı girilmemiş iş pay almaz,
 * hiçbirinin fiyatı yoksa eşit bölünür. Ağırlıkların hepsi biliniyorsa fiyatsız iş (toplama ayağı gibi) de ağırlığınca pay alır.
 * Ek ücretler yalnızca yazıldığı işin gelirine eklenir, bölüşümü değiştirmez.
 */
export function tripResult(sales: ReadonlyArray<string | null>, purchase: string | null, expenses: string | null, kilos: ReadonlyArray<string | null> = [], charges: readonly string[] = []): TripResult {
  const sold = sum(sales)
  const revenue = sold.add(sum(charges))
  const cost = tl(purchase).add(tl(expenses))
  const unpriced = sales.some((s) => tl(s).isZero())
  const weighed = unpriced && kilos.length === sales.length && kilos.every((k) => Number(k ?? 0) > 0)
  const weights = weighed ? kilos.map((k) => Math.round(Number(k) * 10_000)) : sold.isZero() ? sales.map(() => 1) : sales.map((s) => tl(s).amount)
  const parts = sales.length ? cost.allocate(weights) : []
  return {
    revenue: revenue.toDecimalString(),
    cost: cost.toDecimalString(),
    profit: revenue.subtract(cost).toDecimalString(),
    shares: parts.map((part, i) => ({ cost: part.toDecimalString(), profit: tl(sales[i]).add(tl(charges[i])).subtract(part).toDecimalString() })),
  }
}

/** KDV dahil tutar sınırı aşıyorsa kısmi tevkifat uygulanır; sınır yoksa her tutarda uygulanır. */
export function exceedsLimit(net: string, vatRate: number, limit: string | null): boolean {
  if (limit === null) return true
  const amount = tl(net)
  return amount.add(amount.multiply({ numerator: vatRate, denominator: 100 })).compare(tl(limit)) > 0
}

/**
 * Fiyat değişikliği ve formüllü fiyat (Modül Kitapçığı product: `base_list − %x`, `cost + %y`): yüzde ya da
 * tutar farkı, ardından yuvarlama adımı. Hesap oranlarla yapılır, ara yuvarlama yoktur.
 */
import { add, div, formatRatio, mul, parseDecimal, ratio, type Ratio } from './product.ts'

export const PRICE_BASES = ['fixed', 'list', 'cost'] as const
export type PriceBasis = (typeof PRICE_BASES)[number]

/** Fiyatın katı olacağı adım; boşsa 4 ondalık */
export const ROUND_STEPS = ['', '0.01', '0.05', '0.1', '0.5', '1', '5', '10'] as const
export type RoundStep = (typeof ROUND_STEPS)[number]

/** "-12,5" → "-12.5"; −100'den büyük, 1000'i aşmayan ve en çok 4 ondalıklı yüzde. */
export function normalizePercent(text: string): string | undefined {
  const r = parseDecimal(text, 4)
  if (!r || r.n <= -100n * r.d || r.n > 1000n * r.d) return undefined
  return formatRatio(r, 4).replace(/\.?0+$/, '') || '0'
}

/** Adımın en yakın katına yuvarlar (yarım yukarı). */
export function roundTo(value: Ratio, step: string): Ratio {
  const s = parseDecimal(step || '0.0001')!
  return mul(parseDecimal(formatRatio(div(value, s), 0))!, s)
}

export const applyPercent = (value: Ratio, percent: string, step: string): Ratio =>
  roundTo(mul(value, add(ratio(1n, 1n), div(parseDecimal(percent)!, ratio(100n, 1n)))), step)

/** Toplu değişiklikte yeni fiyat (4 ondalık); sonuç sıfırın altına düşerse undefined. */
export function changedPrice(
  price: string,
  change: { readonly mode: 'percent' | 'amount'; readonly value: string; readonly roundTo: string }
): string | undefined {
  const now = parseDecimal(price)!
  const next =
    change.mode === 'percent'
      ? applyPercent(now, change.value, change.roundTo)
      : roundTo(add(now, parseDecimal(change.value)!), change.roundTo)
  return next.n < 0n ? undefined : formatRatio(next, 4)
}

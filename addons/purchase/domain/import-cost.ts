/** İthalat masrafının dosya satırlarına dağıtılması. Saf fonksiyonlar. */
import { Money, allocateProportional, convertMoney, ratio, __ } from '@atlas/kernel'
import { qty, qtyText } from './purchase.ts'

export type CostBasis = 'value' | 'qty' | 'weight'

export interface CostTarget {
  /** Malın bedeli, yerel para */
  readonly value: Money
  readonly qty: string
  /** Toplam kg; girilmediyse null */
  readonly weight: string | null
}
export interface CostShare {
  readonly basis: CostBasis
  readonly amount: Money
}

/** Dağıtım yapılamıyorsa nedeni */
export function basisProblem(basis: CostBasis, targets: readonly CostTarget[]): string | undefined {
  if (!targets.length) return __('dosyada mal satırı yok')
  if (basis === 'weight' && targets.some((t) => !t.weight || qty(t.weight).isZero())) return __('ağırlığa göre dağıtım için bütün satırların ağırlığını girin')
  if (basis === 'value' && targets.every((t) => t.value.amount <= 0)) return __('satırların bedeli sıfır; miktara ya da ağırlığa göre dağıtın')
  return undefined
}

/** Her satıra düşen toplam masraf; toplamı masrafların toplamına eşittir. */
export function shareCosts(costs: readonly CostShare[], targets: readonly CostTarget[], currency: string): Money[] {
  const base = (basis: CostBasis, t: CostTarget): Money => (basis === 'value' ? t.value : Money.of(qty((basis === 'qty' ? t.qty : t.weight) ?? '0').value, currency))
  return costs.reduce(
    (sums, cost) => {
      const parts = allocateProportional(cost.amount, targets.map((t) => base(cost.basis, t)))
      return sums.map((s, i) => s.add(parts[i]!))
    },
    targets.map(() => Money.zero(currency))
  )
}

/** Sipariş satırının `part` kadarının iskontolu bedeli, yerel para */
export function goodsValue(line: { readonly subtotal: string; readonly ordered: string }, part: string, currency: string, rate: string, local: string): Money {
  const ordered = qty(line.ordered)
  if (ordered.isZero()) return Money.zero(local)
  const amount = Money.parse(line.subtotal, currency).multiply(ratio(qty(part).value, ordered.value))
  return currency === local ? amount : convertMoney(amount, rate, local)
}

/**
 * Satırın kabullerinde boş aralığın başlangıcı: başka dosyaların payını almış miktarların arasındaki ilk yeterli boşluk.
 * Boşluk yoksa undefined.
 */
export function freeStart(received: string, size: string, taken: ReadonlyArray<{ readonly start: string; readonly size: string }>): string | undefined {
  let start = qty('0')
  for (const t of [...taken].sort((a, b) => qty(a.start).compare(qty(b.start)))) {
    if (qty(t.start).subtract(start).compare(qty(size)) >= 0) return qtyText(start)
    const end = qty(t.start).add(qty(t.size))
    if (end.compare(start) > 0) start = end
  }
  return qty(received).subtract(start).compare(qty(size)) >= 0 ? qtyText(start) : undefined
}

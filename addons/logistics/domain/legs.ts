/** Birden çok araçla taşınan işin ayakları: durumun ve satışın ayaklara göre hesabı. Saf TypeScript, I/O yok. */
import { Money } from '@atlas/kernel'
import { CURRENCY } from './profit.ts'

export type LegKind = 'collect' | 'main' | 'return'
type LegStatus = 'requested' | 'planned' | 'in_transit' | 'delivered'

/** Ana işin durumu: hepsi teslim edilmeden teslim, biri yola çıkmadan yolda sayılmaz. */
export function jobStatus(legs: readonly string[]): LegStatus {
  if (legs.every((s) => s === 'delivered')) return 'delivered'
  if (legs.some((s) => s === 'in_transit' || s === 'delivered')) return 'in_transit'
  return legs.every((s) => s === 'planned') ? 'planned' : 'requested'
}

export interface LegLoad {
  readonly kind: LegKind
  readonly weightKg: string | null
  readonly pallets: number | null
}

/** Hepsinde doluysa ağırlık, yoksa palet, o da yoksa eşit pay */
function weights(legs: readonly LegLoad[]): number[] {
  for (const pick of [(l: LegLoad) => Number(l.weightKg ?? 0), (l: LegLoad) => l.pallets ?? 0]) if (legs.every((l) => pick(l) > 0)) return legs.map(pick)
  return legs.map(() => 1)
}

/** Satış tutarı teslimat ayaklarına yükleri oranında dağılır; toplama ve dönüş ayakları yalnızca maliyettir. */
export function shareSale(sale: string | null, legs: readonly LegLoad[]): Array<string | null> {
  const main = legs.filter((l) => l.kind === 'main')
  if (sale === null || !main.length) return legs.map(() => null)
  const parts = Money.parse(sale, CURRENCY).allocate(weights(main).map((w) => Math.round(w * 10_000)))
  return legs.map((l) => (l.kind === 'main' ? parts[main.indexOf(l)]!.toDecimalString() : null))
}

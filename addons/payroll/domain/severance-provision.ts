/** Kıdem tazminatı karşılığı (ADR-0052). Saf TypeScript: I/O yok. */
import type { Money } from '@atlas/kernel'
import { rate, tl, ZERO } from './legal.ts'

/** Ayrılacak karşılık: yükten, kıdeme hak kazanmadan ayrılması beklenen pay (%) düşülür. İskonto yapılmaz. */
export const provisionOf = (liability: Money, leaverRate: string): Money => liability.subtract(liability.multiply(rate(leaverRate, 100)))

export interface CenterAmount {
  readonly costCenter: string
  readonly provision: string
}
/** Masraf merkezlerinin önceki karşılığa göre farkı; ayrılan ve merkez değiştiren personelin payı da böyle yer değiştirir. */
export function centerChanges(previous: readonly CenterAmount[], next: readonly CenterAmount[]): Array<{ readonly costCenter: string; readonly change: Money }> {
  const totals = new Map<string, Money>()
  const add = (rows: readonly CenterAmount[], sign: 1 | -1) => {
    for (const r of rows) totals.set(r.costCenter, (totals.get(r.costCenter) ?? ZERO).add(tl(r.provision).multiply(sign)))
  }
  add(previous, -1)
  add(next, 1)
  return [...totals].filter(([, change]) => !change.isZero()).sort(([a], [b]) => (a < b ? -1 : 1)).map(([costCenter, change]) => ({ costCenter, change }))
}

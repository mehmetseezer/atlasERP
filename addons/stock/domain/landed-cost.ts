/** Girişe sonradan eklenen masrafın eldeki ve tüketilmiş mala bölünmesi. Tutar ölçek 2, miktar ölçek 3, maliyet ölçek 4. */
import type { CostMethod, CostState } from './costing.ts'
import { divRound } from './decimal.ts'

/** Birim maliyet = tutar × 10^5 / miktar (ölçek 2 + 5 − 3 = 4) */
const SCALE = 100_000n

/** Toplamı ağırlıklara böler; parçaların toplamı tam olarak `total`'dır. Ağırlık yoksa pay sıfırdır. */
export function split(total: bigint, weights: readonly bigint[]): bigint[] {
  let [rest, base] = [total, weights.reduce((s, w) => s + w, 0n)]
  return weights.map((w) => {
    const part = base > 0n ? divRound(rest * w, base) : 0n
    rest -= part
    base -= w
    return part
  })
}

export interface LandedResult {
  /** Girişin birim maliyet artışı */
  readonly delta: bigint
  /** Yeni ortalama maliyet; FIFO'da değişmez */
  readonly unitCost: bigint
  readonly inventory: bigint
  readonly variance: bigint
}

/** `remaining`: ortalamada eldeki toplam miktar, FIFO'da bu girişin katmanında kalan */
export function landed(method: CostMethod, state: CostState, qty: bigint, remaining: bigint, amount: bigint): LandedResult {
  const left = remaining <= 0n ? 0n : remaining < qty ? remaining : qty
  const inventory = divRound(amount * left, qty)
  return {
    delta: divRound(amount * SCALE, qty),
    unitCost: method === 'fifo' || state.qty <= 0n || left === 0n ? state.unitCost : state.unitCost + divRound(inventory * SCALE, state.qty),
    inventory,
    variance: amount - inventory,
  }
}

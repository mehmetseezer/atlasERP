/**
 * Süreç yeterliliği. Cpk alt grup içi (kısa dönem), Ppk bütün ölçümlerin (uzun dönem) sapmasını kullanır; alt grup bir
 * muayenedir. Ölçüm ve limitler ölçek 4, sapma ölçek 8, oranlar ölçek 2. Kayan nokta kullanılmaz.
 */
import { divRound } from './decimal.ts'

/** Sapmanın ölçümden fazla ondalığı */
const FINE = 10n ** 4n
/** Tek ölçümlü alt gruplarda sapma = ortalama hareketli açıklık / 1,128 */
const D2 = 1_128n

const abs = (v: bigint) => (v < 0n ? -v : v)
/** a / b, işarete duyarlı half-up (b > 0) */
const ratio = (a: bigint, b: bigint) => (a < 0n ? -divRound(-a, b) : divRound(a, b))

/** Tam sayı karekök, aşağı yuvarlar */
export function isqrt(n: bigint): bigint {
  if (n < 2n) return n
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1)
  for (;;) {
    const y = (x + n / x) >> 1n
    if (y >= x) return x
    x = y
  }
}

const total = (values: readonly bigint[]) => values.reduce((s, v) => s + v, 0n)

/** Sapma karelerinin n katı: n·Σx² − (Σx)². Ortalama yuvarlanmadan hesaplanır. */
const spread = (values: readonly bigint[]) => BigInt(values.length) * values.reduce((s, v) => s + v * v, 0n) - total(values) ** 2n

export interface Capability {
  readonly count: number
  readonly mean: bigint
  readonly min: bigint
  readonly max: bigint
  /** Bütün ölçümlerin standart sapması, ölçek 8; tek ölçümde null */
  readonly deviation: bigint | null
  readonly cp: bigint | null
  readonly cpk: bigint | null
  readonly ppk: bigint | null
  readonly outside: number
}

/** Alt gruplar zaman sırasında verilir. Sapma sıfırsa ya da bilinmiyorsa oran hesaplanmaz. */
export function capability(groups: ReadonlyArray<readonly bigint[]>, limits: { readonly lower: bigint | null; readonly upper: bigint | null }): Capability {
  const values = groups.flat()
  const n = BigInt(values.length)
  const { lower, upper } = limits
  const overall = n > 1n ? isqrt(divRound(spread(values) * FINE * FINE, n * (n - 1n))) : null
  const within = withinDeviation(groups)
  const sum = total(values)
  // Pay ve payda n katıyla büyütülür: ortalama yuvarlanmaz.
  const nearest = (deviation: bigint | null) => {
    if (!deviation) return null
    const sides = [...(upper === null ? [] : [upper * n - sum]), ...(lower === null ? [] : [sum - lower * n])]
    if (!sides.length) return null
    const side = sides.reduce((a, b) => (a < b ? a : b))
    return ratio(side * FINE * 100n, 3n * n * deviation)
  }
  return {
    count: values.length,
    mean: ratio(sum, n),
    min: values.reduce((a, b) => (a < b ? a : b)),
    max: values.reduce((a, b) => (a > b ? a : b)),
    deviation: overall,
    cp: within && lower !== null && upper !== null ? ratio((upper - lower) * FINE * 100n, 6n * within) : null,
    cpk: nearest(within),
    ppk: nearest(overall),
    outside: values.filter((v) => (lower !== null && v < lower) || (upper !== null && v > upper)).length,
  }
}

/** Alt grup içi sapma: gruplarda birden çok ölçüm varsa birleşik varyans, yoksa ardışık ölçümlerin hareketli açıklığı. */
function withinDeviation(groups: ReadonlyArray<readonly bigint[]>): bigint | null {
  const wide = groups.filter((g) => g.length > 1)
  const freedom = wide.reduce((s, g) => s + BigInt(g.length - 1), 0n)
  if (freedom > 0n) {
    const squares = wide.reduce((s, g) => s + divRound(spread(g) * FINE * FINE, BigInt(g.length)), 0n)
    return isqrt(divRound(squares, freedom))
  }
  const singles = groups.flat()
  if (singles.length < 2) return null
  const ranges = singles.slice(1).reduce((s, v, i) => s + abs(v - singles[i]!), 0n)
  return divRound(ranges * FINE * 1_000n, BigInt(singles.length - 1) * D2)
}

/**
 * Sabit noktalı ondalık aritmetik (bigint): miktar ölçek 3, birim maliyet ölçek 4, tutar ölçek 2
 * (Modül Kitapçığı "Veri": `unit_cost` ölçek 4). Kayan nokta kullanılmaz.
 */
export const QTY = 3
export const COST = 4
export const VALUE = 2

const PATTERN = /^-?\d{1,15}(\.\d+)?$/

/** "12.5" → 12500n (ölçek 3). Ölçekten fazla basamak half-up yuvarlanır. */
export function parse(text: string, scale: number): bigint {
  const t = text.trim()
  if (!PATTERN.test(t)) throw new Error(`geçersiz sayı: ${text}`)
  const neg = t.startsWith('-')
  const [int, frac = ''] = (neg ? t.slice(1) : t).split('.') as [string, string?]
  const padded = (frac + '0'.repeat(scale + 1)).slice(0, scale + 1)
  let v = BigInt(int + padded.slice(0, scale))
  if (Number(padded[scale]) >= 5) v += 1n
  return neg ? -v : v
}

export function isDecimal(text: string, maxScale: number): boolean {
  const t = text.trim()
  return PATTERN.test(t) && (t.split('.')[1]?.length ?? 0) <= maxScale
}

/** 12500n (ölçek 3) → "12.500" */
export function format(v: bigint, scale: number): string {
  const neg = v < 0n
  const s = (neg ? -v : v).toString().padStart(scale + 1, '0')
  const out = scale ? `${s.slice(0, -scale)}.${s.slice(-scale)}` : s
  return neg ? `-${out}` : out
}

/** a / b, half-up (işarete duyarlı). */
export function divRound(a: bigint, b: bigint): bigint {
  if (b === 0n) throw new Error('sıfıra bölme')
  const neg = a < 0n !== b < 0n
  const [x, y] = [a < 0n ? -a : a, b < 0n ? -b : b]
  const q = (x * 2n + y) / (y * 2n)
  return neg ? -q : q
}

/** Ölçek değiştirir (half-up). */
export function rescale(v: bigint, from: number, to: number): bigint {
  if (to >= from) return v * 10n ** BigInt(to - from)
  return divRound(v, 10n ** BigInt(from - to))
}

/** miktar (ölçek 3) × birim maliyet (ölçek 4) → tutar (ölçek 2) */
export const valueOf = (qty: bigint, unitCost: bigint): bigint => rescale(qty * unitCost, QTY + COST, VALUE)

export const min = (a: bigint, b: bigint) => (a < b ? a : b)
export const max = (a: bigint, b: bigint) => (a > b ? a : b)

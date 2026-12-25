/** Sabit noktalı ondalık aritmetik (bigint): miktar ve sayaç ölçek 4, tutar ölçek 2. Kayan nokta kullanılmaz. */
export const QTY = 4
export const VALUE = 2

/** "12.5" → 125000n (ölçek 4). Ölçekten fazla basamak half-up yuvarlanır. */
export function parse(text: string, scale: number): bigint {
  const t = text.trim()
  if (!/^-?\d{1,15}(\.\d+)?$/.test(t)) throw new Error(`geçersiz sayı: ${text}`)
  const negative = t.startsWith('-')
  const [int = '0', frac = ''] = (negative ? t.slice(1) : t).split('.')
  const digits = frac.padEnd(scale + 1, '0')
  const value = BigInt(int + digits.slice(0, scale)) + (digits[scale]! >= '5' ? 1n : 0n)
  return negative ? -value : value
}

/** 125000n (ölçek 4) → "12.5"; `fixed` ise ondalık basamaklar korunur ("12.50"). */
export function format(value: bigint, scale: number, fixed = false): string {
  const digits = (value < 0n ? -value : value).toString().padStart(scale + 1, '0')
  const text = `${value < 0n ? '-' : ''}${digits.slice(0, -scale)}.${digits.slice(-scale)}`
  return fixed ? text : text.replace(/\.?0+$/, '')
}

/** a / b, half-up (a ≥ 0, b > 0) */
export const divRound = (a: bigint, b: bigint): bigint => (a * 2n + b) / (b * 2n)

export const sum = (values: readonly string[], scale: number): bigint => values.reduce((total, v) => total + parse(v, scale), 0n)

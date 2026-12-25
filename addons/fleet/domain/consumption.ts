/** Ortalama tüketim (iş kuralı 2): tam dolumdan tam doluma gidilen km ve o arada alınan yakıt. */

export interface Fill {
  readonly id: string
  readonly date: string
  readonly liters: string
  readonly full: boolean
  /** Göstergeden bağımsız toplam km; okuma girilmediyse null */
  readonly totalKm: number | null
}

const SCALE = 10_000n
function scaled(value: string): bigint {
  const [whole = '0', fraction = ''] = value.split('.')
  return BigInt(whole) * SCALE + BigInt(fraction.slice(0, 4).padEnd(4, '0'))
}
/** Ondalık metinlerin toplamı, dört haneyle */
const sum = (values: readonly string[]): string => {
  const n = values.reduce((total, v) => total + scaled(v), 0n)
  return `${n / SCALE}.${String(n % SCALE).padStart(4, '0')}`
}
/** Yarım yukarı yuvarlar; iki ondalık */
function ratio(numerator: bigint, denominator: bigint): string {
  const cents = (numerator * 200n + denominator) / (denominator * 2n)
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

/** 42 litre, 600 km → "7.00" (100 km'de) */
export const per100Km = (liters: string, km: number): string | null => (km > 0 ? ratio(scaled(liters) * 100n, BigInt(km) * SCALE) : null)
/** Km başına tutar; km yoksa null */
export const perKm = (amount: string, km: number): string | null => (km > 0 ? ratio(scaled(amount), BigInt(km) * SCALE) : null)
/** Değerin ortalamaya göre farkı, yüzde (tam sayı) */
export const deviation = (value: string, average: string): number => Math.round((Number(value) / Number(average) - 1) * 100)

const order = (a: Fill, b: Fill) => a.date.localeCompare(b.date) || (a.totalKm ?? 0) - (b.totalKm ?? 0) || a.id.localeCompare(b.id)

export interface Interval {
  /** Aralığı kapatan tam dolum */
  readonly id: string
  readonly date: string
  readonly liters: string
  readonly km: number
}
/** Kapanan aralıklar: aradaki kısmi dolumlar da sayılır. Km'si olmayan dolum aralık açmaz ve kapatmaz. */
export function intervals(fills: readonly Fill[]): Interval[] {
  const out: Interval[] = []
  let from: number | undefined
  let liters: string[] = []
  for (const f of [...fills].sort(order)) {
    liters.push(f.liters)
    if (!f.full || f.totalKm === null) continue
    if (from !== undefined && f.totalKm > from) out.push({ id: f.id, date: f.date, liters: sum(liters), km: f.totalKm - from })
    from = f.totalKm
    liters = []
  }
  return out
}

/** Aralıkların ortalaması: toplam yakıt / toplam km */
export const average = (list: readonly Interval[]): string | null =>
  per100Km(sum(list.map((i) => i.liters)), list.reduce((n, i) => n + i.km, 0))

/** Tüketim, önceki ortalamanın eşik yüzdesinden fazla üstünde mi? */
export const isAbnormal = (value: string, before: string | null, tolerance: number): boolean =>
  before !== null && scaled(before) > 0n && scaled(value) * 100n > scaled(before) * BigInt(100 + tolerance)

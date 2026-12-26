/**
 * Liste raporunun ortak hesabı: gruplama ve toplam. Ondalık değerler metin olarak gelir ve tam sayı
 * aritmetiğiyle toplanır (kayan nokta kullanılmaz). Kayıtlı değerler en çok 4, iki alanın çarpımı en çok
 * 10 ondalık basamak taşır.
 */
const SCALE = 10

export type ReportValue = string | number | null | undefined

function scaled(value: ReportValue): bigint {
  if (value === null || value === undefined || value === '') return 0n
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value))
  if (!m || (m[3]?.length ?? 0) > SCALE) throw new RangeError(`toplanamayan değer: ${value}`)
  const n = BigInt(m[2]! + (m[3] ?? '').padEnd(SCALE, '0'))
  return m[1] ? -n : n
}

function decimal(n: bigint): string {
  const digits = (n < 0n ? -n : n).toString().padStart(SCALE + 1, '0')
  const fraction = digits.slice(-SCALE).replace(/0+$/, '')
  return `${n < 0n ? '-' : ''}${digits.slice(0, -SCALE)}${fraction ? `.${fraction}` : ''}`
}

/** "10.5" + "2" → "12.5" */
export const sumDecimals = (values: readonly ReportValue[]): string => decimal(values.reduce<bigint>((sum, v) => sum + scaled(v), 0n))

/** Ondalık metinleri karşılaştırır: küçükse eksi, eşitse 0, büyükse artı. */
export function compareDecimals(a: string | number, b: string | number): number {
  const [x, y] = [scaled(a), scaled(b)]
  return x < y ? -1 : x > y ? 1 : 0
}

/**
 * İki ondalığın tam çarpımı; biri boşsa sonuç da boştur. `percent`: ikinci değer yüzdedir ("1000" × "25" → "250").
 */
export function multiplyDecimals(a: ReportValue, b: ReportValue, o: { readonly percent?: boolean } = {}): string | null {
  const parts = [a, b].map((value) => {
    if (value === null || value === undefined || value === '') return undefined
    const m = /^(-?)(\d+)(?:\.(\d{1,4}))?$/.exec(String(value))
    if (!m) throw new RangeError(`çarpılamayan değer: ${value}`)
    const n = BigInt(m[2]! + (m[3] ?? '').padEnd(4, '0'))
    return m[1] ? -n : n
  })
  if (parts[0] === undefined || parts[1] === undefined) return null
  // 4 + 4 basamak; SCALE'e tamamlanır, yüzdede iki basamak kayar.
  return decimal(parts[0] * parts[1] * (o.percent ? 1n : 100n))
}

const filled = (value: ReportValue) => value !== null && value !== undefined && value !== ''
/** İki ondalığın toplamı; biri boşsa sonuç da boştur. */
export const addDecimals = (a: ReportValue, b: ReportValue): string | null => (filled(a) && filled(b) ? sumDecimals([a, b]) : null)
/** İki ondalığın farkı ("10" − "2.5" → "7.5"); biri boşsa sonuç da boştur. */
export const subtractDecimals = (a: ReportValue, b: ReportValue): string | null => (filled(a) && filled(b) ? decimal(scaled(a) - scaled(b)) : null)

export interface ReportTotals {
  readonly count: number
  /** Toplam adı → ondalık metin */
  readonly totals: Readonly<Record<string, string>>
}
export interface ReportGroup extends ReportTotals {
  /** Gruplanan değer; boşsa '' */
  readonly key: string
}

/** Kayıtları gruplar ve toplar; `group` verilmezse yalnızca genel toplam döner. */
export function summarize<T>(
  rows: readonly T[],
  o: { readonly group?: ((row: T) => string) | undefined; readonly totals: Readonly<Record<string, (row: T) => ReportValue>> }
): { readonly groups: ReportGroup[]; readonly total: ReportTotals } {
  const totalsOf = (list: readonly T[]): ReportTotals => ({
    count: list.length,
    totals: Object.fromEntries(Object.entries(o.totals).map(([name, of]) => [name, sumDecimals(list.map(of))])),
  })
  const { group } = o
  const groups = group ? [...Map.groupBy(rows, group)].map(([key, list]) => ({ key, ...totalsOf(list) })) : []
  return { groups, total: totalsOf(rows) }
}

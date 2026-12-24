/**
 * Liste raporunun ortak hesabı: gruplama ve toplam. Ondalık değerler metin olarak gelir ve tam sayı
 * aritmetiğiyle toplanır (kayan nokta kullanılmaz); en çok 4 ondalık basamak taşınır.
 */
const SCALE = 4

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

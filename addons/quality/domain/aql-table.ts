/**
 * AQL tabloları: satır kuralları ve hazır tablolar (iskelet: atlas make:entity). Saf TypeScript, I/O yok.
 */
import { __ } from '@atlas/kernel'

/** Kuralların gördüğü satır alanları */
export interface AqlTableLineValues {
  readonly lotFrom: number
  readonly lotTo?: number | null | undefined
  readonly sampleSize: number
  readonly acceptNumber: number
}

/** Parti aralıkları küçükten büyüğe, boşluksuz ve çakışmasız olmalı; üst sınırı boş olan yalnızca son satırdır. */
export function aqlTableProblems(lines: readonly AqlTableLineValues[]): string[] {
  if (!lines.length) return [__('En az bir satır girin.')]
  return lines.flatMap((line, i) => {
    const next = lines[i + 1]
    const at = __('{value}. satır:', { value: i + 1 })
    if (line.lotTo !== null && line.lotTo !== undefined && line.lotTo < line.lotFrom) return [__('{at} parti üst sınırı alt sınırdan küçük olamaz.', { at })]
    if (line.acceptNumber >= line.sampleSize) return [__('{at} kabul sayısı numuneden küçük olmalı.', { at })]
    if (next && next.lotFrom !== (line.lotTo ?? Number.NaN) + 1) return [__('{at} sonraki satır bu aralığın bittiği yerden başlamalı.', { at })]
    return []
  })
}

type StandardRow = readonly [lotFrom: number, lotTo: number | null, sampleSize: number, acceptNumber: number]

/** ISO 2859-1 tek katlı, normal muayene, genel seviye II. Kabul sayısı aşılırsa parti reddedilir. */
export const STANDARD_TABLES: ReadonlyArray<{ readonly code: string; readonly name: string; readonly rows: readonly StandardRow[] }> = [
  {
    code: 'AQL-10',
    name: 'AQL 1,0 (seviye II, normal)',
    rows: [[2, 150, 13, 0], [151, 500, 50, 1], [501, 1200, 80, 2], [1201, 3200, 125, 3], [3201, 10000, 200, 5], [10001, 35000, 315, 7], [35001, 150000, 500, 10], [150001, 500000, 800, 14], [500001, null, 1250, 21]],
  },
  {
    code: 'AQL-25',
    name: 'AQL 2,5 (seviye II, normal)',
    rows: [[2, 50, 5, 0], [51, 150, 20, 1], [151, 280, 32, 2], [281, 500, 50, 3], [501, 1200, 80, 5], [1201, 3200, 125, 7], [3201, 10000, 200, 10], [10001, 35000, 315, 14], [35001, null, 500, 21]],
  },
  {
    code: 'AQL-40',
    name: 'AQL 4,0 (seviye II, normal)',
    rows: [[2, 25, 3, 0], [26, 90, 13, 1], [91, 150, 20, 2], [151, 280, 32, 3], [281, 500, 50, 5], [501, 1200, 80, 7], [1201, 3200, 125, 10], [3201, 10000, 200, 14], [10001, null, 315, 21]],
  },
]

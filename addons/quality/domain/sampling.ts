/** Numune büyüklüğü (iş kuralı 4). Saf TypeScript, I/O yok; miktarlar ölçek 4. */
import { QTY, parse } from './decimal.ts'

export type Sampling = 'all' | 'fixed' | 'percent' | 'aql'

export interface SamplingRow {
  readonly lotFrom: number
  readonly lotTo?: number | null | undefined
  readonly sampleSize: number
  readonly acceptNumber: number
}

export interface SamplePlan {
  readonly sampleSize: number
  /** Kabul için izin verilen en çok hatalı numune */
  readonly acceptNumber: number
}

const ONE = 10n ** BigInt(QTY)
const ceilDiv = (a: bigint, b: bigint) => Number((a + b - 1n) / b)

/** Numune tam sayıdır: 12,5 kg'lık partide en çok 13 numune. Numune partiyi aşarsa partinin tamamı bakılır. */
export function sampleOf(sampling: Sampling, lotQty: string, value: string | null, table: readonly SamplingRow[]): SamplePlan {
  const lot = parse(lotQty, QTY)
  const units = ceilDiv(lot, ONE)
  const upTo = (n: number) => Math.max(1, Math.min(units, n))
  if (sampling === 'fixed') return { sampleSize: upTo(ceilDiv(parse(value ?? '1', QTY), ONE)), acceptNumber: 0 }
  if (sampling === 'percent') return { sampleSize: upTo(ceilDiv(lot * parse(value ?? '100', QTY), 100n * ONE * ONE)), acceptNumber: 0 }
  if (sampling === 'aql') {
    const row = table.find((r) => units >= r.lotFrom && (r.lotTo === null || r.lotTo === undefined || units <= r.lotTo))
    if (row) return { sampleSize: upTo(row.sampleSize), acceptNumber: row.acceptNumber }
  }
  return { sampleSize: units, acceptNumber: 0 }
}

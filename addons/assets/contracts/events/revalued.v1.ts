/** Integration event sözleşmesi: assets.revalued.v1. Yeniden değerleme kesinleşti; muhasebe farkı 522'ye yazar. */
import { defineEvent } from '@atlas/sdk'

export interface RevaluedLine {
  readonly assetId: string
  readonly classId: string
  /** Sınıfın muhasebe hesap grubu (`AssetAccountGroup`) */
  readonly accountGroup: string
  readonly costIncrease: string
  readonly accumulatedIncrease: string
}
export interface RevaluedV1Payload {
  readonly revaluationId: string
  readonly number: string
  /** Değerleme günü: dönemin son günü */
  readonly date: string
  /** Yüzde */
  readonly rate: string
  readonly lines: readonly RevaluedLine[]
}

export const RevaluedV1 = defineEvent<RevaluedV1Payload>('assets.revalued.v1')

const text = (value: unknown, name: string): string => {
  if (typeof value !== 'string' || !value) throw new Error(`${name} boş olmayan metin olmalı`)
  return value
}
export function parseRevaluedV1(payload: unknown): RevaluedV1Payload {
  const v = (payload ?? {}) as Partial<RevaluedV1Payload>
  if (!Array.isArray(v.lines)) throw new Error('lines liste olmalı')
  return {
    revaluationId: text(v.revaluationId, 'revaluationId'),
    number: text(v.number, 'number'),
    date: text(v.date, 'date'),
    rate: text(v.rate, 'rate'),
    lines: (v.lines as readonly RevaluedLine[]).map((l) => ({
      assetId: text(l.assetId, 'assetId'),
      classId: text(l.classId, 'classId'),
      accountGroup: text(l.accountGroup, 'accountGroup'),
      costIncrease: text(l.costIncrease, 'costIncrease'),
      accumulatedIncrease: text(l.accumulatedIncrease, 'accumulatedIncrease'),
    })),
  }
}

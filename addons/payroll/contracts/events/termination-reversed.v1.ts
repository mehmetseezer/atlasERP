/**
 * Integration event sözleşmesi: payroll.termination-reversed.v1 (Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface TerminationReversedV1Payload {
  readonly terminationId: string
  readonly number: string
  /** Muhasebe tarihi: ters kayıt asıl fişin gününe yazılır */
  readonly lastDay: string
  readonly reason: string
}

export const TerminationReversedV1 = defineEvent<TerminationReversedV1Payload>('payroll.termination-reversed.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseTerminationReversedV1(payload: unknown): TerminationReversedV1Payload {
  const v = (payload ?? {}) as Partial<TerminationReversedV1Payload>
  for (const key of ['terminationId', 'number', 'lastDay', 'reason'] as const)
    if (typeof v[key] !== 'string' || v[key].length === 0) throw new Error(`${key} boş olmayan metin olmalı`)
  return { terminationId: v.terminationId!, number: v.number!, lastDay: v.lastDay!, reason: v.reason! }
}

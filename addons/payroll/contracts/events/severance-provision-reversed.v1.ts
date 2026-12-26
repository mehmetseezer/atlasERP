/**
 * Integration event sözleşmesi: payroll.severance-provision-reversed.v1 (Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface SeveranceProvisionReversedV1Payload {
  readonly provisionId: string
  readonly number: string
  /** Muhasebe tarihi: ters kayıt asıl fişin gününe yazılır */
  readonly date: string
  readonly reason: string
}

export const SeveranceProvisionReversedV1 = defineEvent<SeveranceProvisionReversedV1Payload>('payroll.severance-provision-reversed.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseSeveranceProvisionReversedV1(payload: unknown): SeveranceProvisionReversedV1Payload {
  const v = (payload ?? {}) as Partial<SeveranceProvisionReversedV1Payload>
  for (const key of ['provisionId', 'number', 'date', 'reason'] as const)
    if (typeof v[key] !== 'string' || v[key].length === 0) throw new Error(`${key} boş olmayan metin olmalı`)
  return { provisionId: v.provisionId!, number: v.number!, date: v.date!, reason: v.reason! }
}

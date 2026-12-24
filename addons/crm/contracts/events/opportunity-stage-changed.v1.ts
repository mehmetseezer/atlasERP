/**
 * Integration event sözleşmesi: crm.opportunity-stage-changed.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface OpportunityStageChangedV1Payload {
  readonly opportunityId: string
  readonly from?: string
  readonly to?: string
}

export const OpportunityStageChangedV1 = defineEvent<OpportunityStageChangedV1Payload>('crm.opportunity-stage-changed.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseOpportunityStageChangedV1(payload: unknown): OpportunityStageChangedV1Payload {
  const v = (payload ?? {}) as Partial<OpportunityStageChangedV1Payload>
  if (typeof v.opportunityId !== 'string' || v.opportunityId.length === 0) throw new Error('opportunityId boş olmayan metin olmalı')
  if (v.from !== undefined && typeof v.from !== 'string') throw new Error('from metin olmalı')
  if (v.to !== undefined && typeof v.to !== 'string') throw new Error('to metin olmalı')
  return {
    opportunityId: v.opportunityId!,
    ...(v.from !== undefined ? { from: v.from } : {}),
    ...(v.to !== undefined ? { to: v.to } : {}),
  }
}

/**
 * Integration event sözleşmesi: crm.opportunity-won.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface OpportunityWonV1Payload {
  readonly opportunityId: string
  readonly partnerId: string
  readonly expectedRevenue?: string
}

export const OpportunityWonV1 = defineEvent<OpportunityWonV1Payload>('crm.opportunity-won.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseOpportunityWonV1(payload: unknown): OpportunityWonV1Payload {
  const v = (payload ?? {}) as Partial<OpportunityWonV1Payload>
  if (typeof v.opportunityId !== 'string' || v.opportunityId.length === 0) throw new Error('opportunityId boş olmayan metin olmalı')
  if (typeof v.partnerId !== 'string' || v.partnerId.length === 0) throw new Error('partnerId boş olmayan metin olmalı')
  if (v.expectedRevenue !== undefined && typeof v.expectedRevenue !== 'string') throw new Error('expectedRevenue metin olmalı')
  return {
    opportunityId: v.opportunityId!,
    partnerId: v.partnerId!,
    ...(v.expectedRevenue !== undefined ? { expectedRevenue: v.expectedRevenue } : {}),
  }
}

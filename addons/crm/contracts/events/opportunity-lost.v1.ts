/**
 * Integration event sözleşmesi: crm.opportunity-lost.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface OpportunityLostV1Payload {
  readonly opportunityId: string
  readonly partnerId: string
  readonly expectedRevenue?: string
  readonly lostReasonId?: string
}

export const OpportunityLostV1 = defineEvent<OpportunityLostV1Payload>('crm.opportunity-lost.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseOpportunityLostV1(payload: unknown): OpportunityLostV1Payload {
  const v = (payload ?? {}) as Partial<OpportunityLostV1Payload>
  if (typeof v.opportunityId !== 'string' || v.opportunityId.length === 0) throw new Error('opportunityId boş olmayan metin olmalı')
  if (typeof v.partnerId !== 'string' || v.partnerId.length === 0) throw new Error('partnerId boş olmayan metin olmalı')
  if (v.expectedRevenue !== undefined && typeof v.expectedRevenue !== 'string') throw new Error('expectedRevenue metin olmalı')
  if (v.lostReasonId !== undefined && typeof v.lostReasonId !== 'string') throw new Error('lostReasonId metin olmalı')
  return {
    opportunityId: v.opportunityId!,
    partnerId: v.partnerId!,
    ...(v.expectedRevenue !== undefined ? { expectedRevenue: v.expectedRevenue } : {}),
    ...(v.lostReasonId !== undefined ? { lostReasonId: v.lostReasonId } : {}),
  }
}

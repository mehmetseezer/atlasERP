/**
 * Integration event sözleşmesi: crm.lead-converted.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface LeadConvertedV1Payload {
  readonly leadId: string
  readonly partnerId?: string
  readonly opportunityId?: string
}

export const LeadConvertedV1 = defineEvent<LeadConvertedV1Payload>('crm.lead-converted.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseLeadConvertedV1(payload: unknown): LeadConvertedV1Payload {
  const v = (payload ?? {}) as Partial<LeadConvertedV1Payload>
  if (typeof v.leadId !== 'string' || v.leadId.length === 0) throw new Error('leadId boş olmayan metin olmalı')
  if (v.partnerId !== undefined && typeof v.partnerId !== 'string') throw new Error('partnerId metin olmalı')
  if (v.opportunityId !== undefined && typeof v.opportunityId !== 'string') throw new Error('opportunityId metin olmalı')
  return {
    leadId: v.leadId!,
    ...(v.partnerId !== undefined ? { partnerId: v.partnerId } : {}),
    ...(v.opportunityId !== undefined ? { opportunityId: v.opportunityId } : {}),
  }
}

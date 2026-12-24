/**
 * Integration event sözleşmesi: crm.lead-created.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface LeadCreatedV1Payload {
  readonly leadId: string
  readonly title: string
  readonly companyName: string
  readonly email?: string
  readonly phone?: string
  readonly sourceId?: string
}

export const LeadCreatedV1 = defineEvent<LeadCreatedV1Payload>('crm.lead-created.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseLeadCreatedV1(payload: unknown): LeadCreatedV1Payload {
  const v = (payload ?? {}) as Partial<LeadCreatedV1Payload>
  if (typeof v.leadId !== 'string' || v.leadId.length === 0) throw new Error('leadId boş olmayan metin olmalı')
  if (typeof v.title !== 'string' || v.title.length === 0) throw new Error('title boş olmayan metin olmalı')
  if (typeof v.companyName !== 'string' || v.companyName.length === 0) throw new Error('companyName boş olmayan metin olmalı')
  if (v.email !== undefined && typeof v.email !== 'string') throw new Error('email metin olmalı')
  if (v.phone !== undefined && typeof v.phone !== 'string') throw new Error('phone metin olmalı')
  if (v.sourceId !== undefined && typeof v.sourceId !== 'string') throw new Error('sourceId metin olmalı')
  return {
    leadId: v.leadId!,
    title: v.title!,
    companyName: v.companyName!,
    ...(v.email !== undefined ? { email: v.email } : {}),
    ...(v.phone !== undefined ? { phone: v.phone } : {}),
    ...(v.sourceId !== undefined ? { sourceId: v.sourceId } : {}),
  }
}

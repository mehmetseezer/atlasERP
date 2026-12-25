/**
 * Integration event sözleşmesi: helpdesk.sla-breached.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface SlaBreachedV1Payload {
  readonly ticketId: string
  readonly target: string
  readonly dueAt: string
}

export const SlaBreachedV1 = defineEvent<SlaBreachedV1Payload>('helpdesk.sla-breached.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseSlaBreachedV1(payload: unknown): SlaBreachedV1Payload {
  const v = (payload ?? {}) as Partial<SlaBreachedV1Payload>
  if (typeof v.ticketId !== 'string' || v.ticketId.length === 0) throw new Error('ticketId boş olmayan metin olmalı')
  if (typeof v.target !== 'string' || v.target.length === 0) throw new Error('target boş olmayan metin olmalı')
  if (typeof v.dueAt !== 'string' || v.dueAt.length === 0) throw new Error('dueAt boş olmayan metin olmalı')
  return {
    ticketId: v.ticketId!,
    target: v.target!,
    dueAt: v.dueAt!,
  }
}

/**
 * Integration event sözleşmesi: helpdesk.ticket-resolved.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface TicketResolvedV1Payload {
  readonly ticketId: string
  readonly partnerId?: string
}

export const TicketResolvedV1 = defineEvent<TicketResolvedV1Payload>('helpdesk.ticket-resolved.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseTicketResolvedV1(payload: unknown): TicketResolvedV1Payload {
  const v = (payload ?? {}) as Partial<TicketResolvedV1Payload>
  if (typeof v.ticketId !== 'string' || v.ticketId.length === 0) throw new Error('ticketId boş olmayan metin olmalı')
  if (v.partnerId !== undefined && typeof v.partnerId !== 'string') throw new Error('partnerId metin olmalı')
  return {
    ticketId: v.ticketId!,
    ...(v.partnerId !== undefined ? { partnerId: v.partnerId } : {}),
  }
}

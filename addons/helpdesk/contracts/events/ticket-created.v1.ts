/**
 * Integration event sözleşmesi: helpdesk.ticket-created.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface TicketCreatedV1Payload {
  readonly ticketId: string
  readonly number: string
  readonly channel: 'email' | 'phone' | 'portal' | 'web'
  readonly partnerId?: string
  readonly priority?: 'low' | 'normal' | 'high' | 'urgent'
}

export const TicketCreatedV1 = defineEvent<TicketCreatedV1Payload>('helpdesk.ticket-created.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseTicketCreatedV1(payload: unknown): TicketCreatedV1Payload {
  const v = (payload ?? {}) as Partial<TicketCreatedV1Payload>
  if (typeof v.ticketId !== 'string' || v.ticketId.length === 0) throw new Error('ticketId boş olmayan metin olmalı')
  if (typeof v.number !== 'string') throw new Error('number metin olmalı')
  if (!['email', 'phone', 'portal', 'web'].includes(v.channel as string)) throw new Error('channel listedeki değerlerden biri olmalı')
  if (v.partnerId !== undefined && typeof v.partnerId !== 'string') throw new Error('partnerId metin olmalı')
  if (v.priority !== undefined && !['low', 'normal', 'high', 'urgent'].includes(v.priority as string)) throw new Error('priority listedeki değerlerden biri olmalı')
  return {
    ticketId: v.ticketId!,
    number: v.number!,
    channel: v.channel!,
    ...(v.partnerId !== undefined ? { partnerId: v.partnerId } : {}),
    ...(v.priority !== undefined ? { priority: v.priority } : {}),
  }
}

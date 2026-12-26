/** Gelen kutusuna yeni belge düştü. Gönderenin kimliği taşınmaz; `GetInboxDocument` ile okunur (ADR-0017). */
import { defineEvent } from '@atlas/sdk'

export interface InboxReceivedV1Payload {
  readonly inboxId: string
  /** `efatura` ya da `eirsaliye` */
  readonly kind: string
  readonly documentNo: string
  /** ETTN */
  readonly uuid: string
}
export const InboxReceivedV1 = defineEvent<InboxReceivedV1Payload>('edocument.inbox-received.v1')

export function parseInboxReceivedV1(payload: unknown): InboxReceivedV1Payload {
  if (typeof payload !== 'object' || payload === null) throw new Error('payload nesne olmalı')
  const v = payload as Record<string, unknown>
  const text = (key: string): string => {
    const value = v[key]
    if (typeof value !== 'string' || value === '') throw new Error(`${key} boş olmayan metin olmalı`)
    return value
  }
  return { inboxId: text('inboxId'), kind: text('kind'), documentNo: text('documentNo'), uuid: text('uuid') }
}

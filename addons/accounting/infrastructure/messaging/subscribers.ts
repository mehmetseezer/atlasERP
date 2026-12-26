/**
 * Onay sonuçları elle girilen fişe işlenir (iş kuralı 12).
 *
 * Kaynak modüllerin olaylarının tüketicileri: her olay, inbox kaydıyla aynı transaction'da işlenir. Fişin oluşamaması
 * tüketici hatası değildir; olay `failed` olarak kaydedilir ve kullanıcı yeniden işler (iş kuralı 4).
 */
import type { EventDefinition, SubscriberRegistry } from '@atlas/sdk'
import { RecordSourceEvent } from '../../application/posting.ts'
import { ApplyEntryApproval } from '../../application/entries.ts'
import { APPROVAL_ENTRY } from '../../application/deps.ts'
import {
  ApprovalGrantedV1,
  ApprovalRejectedV1,
  ApprovalWithdrawnV1,
  parseApprovalGrantedV1,
  parseApprovalRejectedV1,
  parseApprovalWithdrawnV1,
} from '../adapters/base.ts'
import { SOURCE_EVENTS } from '../adapters/source-events.ts'

/** `finance.invoice-posted.v1` → `accounting.on-invoice-posted` */
const consumerName = (event: string) => `accounting.on-${event.slice(event.indexOf('.') + 1).replace(/\.v\d+$/, '')}`

export function registerSubscribers(subscribe: SubscriberRegistry): void {
  for (const event of SOURCE_EVENTS)
    subscribe.register({
      name: consumerName(event.name),
      event,
      async handle(envelope, ctx) {
        await ctx.commands.dispatch(RecordSourceEvent, {
          eventId: envelope.eventId,
          eventType: event.name,
          occurredAt: String(envelope.occurredAt),
          actorId: envelope.actorId,
          payload: envelope.payload,
        })
      },
    })
  const onApproval = <P>(
    decision: 'granted' | 'rejected' | 'withdrawn',
    event: EventDefinition<P>,
    parse: (payload: unknown) => { requestId: string; documentType: string; documentId: string; reason?: string }
  ) =>
    subscribe.register({
      name: `accounting.entry-approval-${decision}`,
      event,
      async handle(envelope, ctx) {
        const { documentType, requestId, documentId, reason } = parse(envelope.payload)
        if (documentType !== APPROVAL_ENTRY) return
        await ctx.commands.dispatch(ApplyEntryApproval, {
          requestId,
          documentId,
          decision,
          ...(reason ? { reason } : {}),
        })
      },
    })
  onApproval('granted', ApprovalGrantedV1, parseApprovalGrantedV1)
  onApproval('rejected', ApprovalRejectedV1, parseApprovalRejectedV1)
  onApproval('withdrawn', ApprovalWithdrawnV1, (payload) => {
    const e = parseApprovalWithdrawnV1(payload)
    return { ...e, reason: e.comment }
  })
}

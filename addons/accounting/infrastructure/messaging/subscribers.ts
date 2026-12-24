/**
 * Finans olaylarının tüketicileri: her olay, inbox kaydıyla aynı transaction'da işlenir. Fişin oluşamaması
 * tüketici hatası değildir; olay `failed` olarak kaydedilir ve kullanıcı yeniden işler (iş kuralı 4).
 */
import type { SubscriberRegistry } from '@atlas/sdk'
import { RecordSourceEvent } from '../../application/posting.ts'
import { FINANCE_EVENTS } from '../adapters/finance.ts'

/** `finance.invoice-posted.v1` → `accounting.on-invoice-posted` */
const consumerName = (event: string) => `accounting.on-${event.slice('finance.'.length).replace(/\.v\d+$/, '')}`

export function registerSubscribers(subscribe: SubscriberRegistry): void {
  for (const event of FINANCE_EVENTS)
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
}

/** Nakliyenin finans olay tüketicileri (ADR-0075). Inbox aynı olayı ikinci kez işlemez. */
import type { SubscriberRegistry } from '@atlas/sdk'
import { InvoiceCancelledV1, InvoiceDraftDeletedV1, InvoicePostedV1, parseInvoiceCancelledV1, parseInvoiceDraftDeletedV1, toInboundTripInvoice } from '../adapters/invoice-events.ts'
import { RecordTripInvoice, ReverseInvoice } from '../../application/trip-bills.ts'

export function registerSubscribers(subscribe: SubscriberRegistry): void {
  subscribe.register({
    name: 'logistics.carrier-bill-posted',
    event: InvoicePostedV1,
    async handle(envelope, ctx) {
      const invoice = toInboundTripInvoice(envelope.payload)
      if (invoice) await ctx.commands.dispatch(RecordTripInvoice, invoice)
    },
  })
  subscribe.register({
    name: 'logistics.invoice-cancelled',
    event: InvoiceCancelledV1,
    async handle(envelope, ctx) {
      await ctx.commands.dispatch(ReverseInvoice, { invoiceId: parseInvoiceCancelledV1(envelope.payload).invoiceId })
    },
  })
  subscribe.register({
    name: 'logistics.invoice-draft-deleted',
    event: InvoiceDraftDeletedV1,
    async handle(envelope, ctx) {
      await ctx.commands.dispatch(ReverseInvoice, { invoiceId: parseInvoiceDraftDeletedV1(envelope.payload).invoiceId })
    },
  })
}

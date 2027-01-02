/**
 * Fatura kesinleşince XML hazırlanır ve gönderim kuyruğa alınır; iptal edilince belge kapatılır. Yeni ya da değişen
 * carinin mükellef durumu, fatura kesilmeden önce sorgulanır. Müşteriye sevk ve tedarikçiye iade çıkışı e-İrsaliye doğurur.
 */
import type { SubscriberRegistry } from '@atlas/sdk'
import { CloseCancelledInvoice, PrepareDocument } from '../../application/documents.ts'
import { PrepareDespatch } from '../../application/despatch.ts'
import { CheckPartnerTaxpayer } from '../../application/taxpayers.ts'
import {
  PartnerCreatedV1,
  PartnerUpdatedV1,
  parsePartnerCreatedV1,
  parsePartnerUpdatedV1,
} from '../adapters/contacts.ts'
import {
  InvoiceCancelledV1,
  InvoicePostedV1,
  parseInvoiceCancelledV1,
  parseInvoicePostedV1,
} from '../adapters/finance.ts'
import { DeliveryDoneV1, ReturnShippedV1, parseTransferDoneV1 } from '../adapters/stock.ts'

export function registerSubscribers(subscribe: SubscriberRegistry): void {
  subscribe.register({
    name: 'edocument.on-invoice-posted',
    event: InvoicePostedV1,
    async handle(envelope, ctx) {
      const { invoiceId } = parseInvoicePostedV1(envelope.payload)
      await ctx.commands.dispatch(PrepareDocument, { invoiceId, actorId: envelope.actorId ?? '' })
    },
  })
  subscribe.register({
    name: 'edocument.on-invoice-cancelled',
    event: InvoiceCancelledV1,
    async handle(envelope, ctx) {
      const { invoiceId, reason } = parseInvoiceCancelledV1(envelope.payload)
      await ctx.commands.dispatch(CloseCancelledInvoice, { invoiceId, reason })
    },
  })
  subscribe.register({
    name: 'edocument.on-partner-created',
    event: PartnerCreatedV1,
    async handle(envelope, ctx) {
      const { partnerId } = parsePartnerCreatedV1(envelope.payload)
      await ctx.commands.dispatch(CheckPartnerTaxpayer, { partnerId })
    },
  })
  subscribe.register({
    name: 'edocument.on-partner-updated',
    event: PartnerUpdatedV1,
    async handle(envelope, ctx) {
      const { partnerId } = parsePartnerUpdatedV1(envelope.payload)
      await ctx.commands.dispatch(CheckPartnerTaxpayer, { partnerId })
    },
  })
  for (const [name, event] of [
    ['edocument.on-delivery-done', DeliveryDoneV1],
    ['edocument.on-return-shipped', ReturnShippedV1],
  ] as const)
    subscribe.register({
      name,
      event,
      async handle(envelope, ctx) {
        const { transferId, ownerId } = parseTransferDoneV1(envelope.payload)
        // Emanet malın sevk irsaliyesini malın sahibi düzenler; gerekirse transfer ekranından elle düzenlenir.
        if (ownerId) return
        await ctx.commands.dispatch(PrepareDespatch, { transferId, actorId: envelope.actorId ?? '' })
      },
    })
}

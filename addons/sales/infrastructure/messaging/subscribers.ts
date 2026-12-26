/**
 * Satışın olay tüketicileri (Modül Kitapçığı sales, "Bağımlılıklar"). Her tüketici olayı bir iç
 * komuta çevirir; komut tüketicinin transaction'ına katılır. Inbox aynı olayı ikinci kez işlemez,
 * iç komutlar da aynı belge yeniden gelince miktarı üzerine yazar (kabul 4).
 */
import type { SubscriberRegistry } from '@atlas/sdk'
import {
  ApprovalGrantedV1,
  ApprovalRejectedV1,
  ApprovalWithdrawnV1,
  parseApprovalGrantedV1,
  parseApprovalRejectedV1,
  parseApprovalWithdrawnV1,
} from '../adapters/approvals.ts'
import {
  APPROVAL_DISCOUNT,
  APPROVAL_ORDER,
  ApplyOrderApproval,
  CancelOrderInvoice,
  RecordOrderDelivery,
  RecordOrderInvoice,
} from '../../application/fulfilment.ts'
import { RecordOrderCosts } from '../../application/margin.ts'
import { OrderConfirmedV1, parseOrderConfirmedV1 } from '../../contracts/index.ts'
import { RecordStockReturn } from '../../application/returns.ts'
import {
  DeliveryDoneV1,
  InvoiceCancelledV1,
  InvoicePostedV1,
  ReturnReceivedV1,
  toInboundDelivery,
  toInboundInvoice,
  toInboundInvoiceCancel,
} from '../adapters/inbound-events.ts'

const ORDER_TYPES = new Set([APPROVAL_ORDER, APPROVAL_DISCOUNT])

export function registerSubscribers(subscribe: SubscriberRegistry): void {
  subscribe.register({
    name: 'sales.order-approval-granted',
    event: ApprovalGrantedV1,
    async handle(envelope, ctx) {
      const e = parseApprovalGrantedV1(envelope.payload)
      if (!ORDER_TYPES.has(e.documentType)) return
      await ctx.commands.dispatch(ApplyOrderApproval, {
        requestId: e.requestId,
        documentId: e.documentId,
        decision: 'granted',
        documentType: e.documentType,
        ...(e.requestedBy ? { requestedBy: e.requestedBy } : {}),
      })
    },
  })
  subscribe.register({
    name: 'sales.order-approval-rejected',
    event: ApprovalRejectedV1,
    async handle(envelope, ctx) {
      const e = parseApprovalRejectedV1(envelope.payload)
      if (!ORDER_TYPES.has(e.documentType)) return
      await ctx.commands.dispatch(ApplyOrderApproval, {
        requestId: e.requestId,
        documentId: e.documentId,
        decision: 'rejected',
        reason: e.reason,
      })
    },
  })
  subscribe.register({
    name: 'sales.order-approval-withdrawn',
    event: ApprovalWithdrawnV1,
    async handle(envelope, ctx) {
      const e = parseApprovalWithdrawnV1(envelope.payload)
      if (!ORDER_TYPES.has(e.documentType)) return
      await ctx.commands.dispatch(ApplyOrderApproval, {
        requestId: e.requestId,
        documentId: e.documentId,
        decision: 'withdrawn',
        reason: e.comment,
      })
    },
  })
  // Maliyet onay anında dondurulur. Sistem okur: siparişi onaylayan kullanıcının maliyet izni olmayabilir.
  subscribe.register({
    name: 'sales.order-cost-snapshot',
    event: OrderConfirmedV1,
    async handle(envelope, ctx) {
      await ctx.commands.dispatch(RecordOrderCosts, { orderId: parseOrderConfirmedV1(envelope.payload).orderId })
    },
  })
  subscribe.register({
    name: 'sales.order-delivery-done',
    event: DeliveryDoneV1,
    async handle(envelope, ctx) {
      await ctx.commands.dispatch(RecordOrderDelivery, toInboundDelivery(envelope.payload))
    },
  })
  subscribe.register({
    name: 'sales.order-stock-return',
    event: ReturnReceivedV1,
    async handle(envelope, ctx) {
      await ctx.commands.dispatch(RecordStockReturn, toInboundDelivery(envelope.payload))
    },
  })
  subscribe.register({
    name: 'sales.order-invoice-posted',
    event: InvoicePostedV1,
    async handle(envelope, ctx) {
      await ctx.commands.dispatch(RecordOrderInvoice, toInboundInvoice(envelope.payload))
    },
  })
  subscribe.register({
    name: 'sales.order-invoice-cancelled',
    event: InvoiceCancelledV1,
    async handle(envelope, ctx) {
      await ctx.commands.dispatch(CancelOrderInvoice, toInboundInvoiceCancel(envelope.payload))
    },
  })
}

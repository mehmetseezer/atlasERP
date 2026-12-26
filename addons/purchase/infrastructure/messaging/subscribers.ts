/**
 * Satın almanın olay tüketicileri (Modül Kitapçığı 15.3). Her tüketici olayı bir iç komuta
 * çevirir; komut tüketicinin transaction'ına katılır. Inbox aynı olayı ikinci kez işlemez.
 */
import type { SubscriberRegistry } from '@atlas/sdk'
import {
  ApprovalGrantedV1,
  ApprovalRejectedV1,
  ApprovalWithdrawnV1,
  parseApprovalGrantedV1,
  parseApprovalRejectedV1,
  parseApprovalWithdrawnV1,
} from '../adapters/base.ts'
import { APPROVAL_ORDER } from '../../application/deps.ts'
import { ApplyPurchaseOrderApproval } from '../../application/orders.ts'
import { RecordStockReceipt } from '../../application/receipts.ts'
import { APPROVAL_REQUISITION, ApplyPurchaseRequisitionApproval } from '../../application/requisitions.ts'
import { RecordReturnShipmentCancelled, RecordStockReturnToSupplier } from '../../application/returns.ts'
import { ReceiptDoneV1, ReorderSuggestedV1, ReturnShippedV1, SubcontractChangedV1, TransferCancelledV1, parseTransferCancelledV1, parseSubcontractChangedV1, parseTransferDoneV1, toInboundReorder } from '../adapters/stock.ts'
import { RecordReorderSuggestion } from '../../application/reorder.ts'
import { RecordSubcontract } from '../../application/subcontracts.ts'
import { RecordQualityScore } from '../../application/scores.ts'
import { SupplierScoreUpdatedV1, toInboundQualityScore } from '../adapters/quality.ts'
import { InvoiceCancelledV1, InvoicePostedV1, toInboundBill, toInboundBillCancel } from '../adapters/finance.ts'
import { CancelVendorBill, RecordVendorBill } from '../../application/match.ts'

/** Onay sonucu belge türüne göre sipariş veya talep komutuna gider. */
const applyCommand = (documentType: string) =>
  documentType === APPROVAL_ORDER
    ? ApplyPurchaseOrderApproval
    : documentType === APPROVAL_REQUISITION
      ? ApplyPurchaseRequisitionApproval
      : undefined

export function registerSubscribers(subscribe: SubscriberRegistry): void {
  subscribe.register({
    name: 'purchase.order-approval-granted',
    event: ApprovalGrantedV1,
    async handle(envelope, ctx) {
      const e = parseApprovalGrantedV1(envelope.payload)
      const command = applyCommand(e.documentType)
      if (!command) return
      await ctx.commands.dispatch(command, {
        requestId: e.requestId,
        documentId: e.documentId,
        decision: 'granted',
      })
    },
  })
  subscribe.register({
    name: 'purchase.order-approval-rejected',
    event: ApprovalRejectedV1,
    async handle(envelope, ctx) {
      const e = parseApprovalRejectedV1(envelope.payload)
      const command = applyCommand(e.documentType)
      if (!command) return
      await ctx.commands.dispatch(command, {
        requestId: e.requestId,
        documentId: e.documentId,
        decision: 'rejected',
        reason: e.reason,
      })
    },
  })
  subscribe.register({
    name: 'purchase.order-approval-withdrawn',
    event: ApprovalWithdrawnV1,
    async handle(envelope, ctx) {
      const e = parseApprovalWithdrawnV1(envelope.payload)
      const command = applyCommand(e.documentType)
      if (!command) return
      await ctx.commands.dispatch(command, {
        requestId: e.requestId,
        documentId: e.documentId,
        decision: 'withdrawn',
        reason: e.comment,
      })
    },
  })
  subscribe.register({
    name: 'purchase.order-receipt-done',
    event: ReceiptDoneV1,
    async handle(envelope, ctx) {
      const e = parseTransferDoneV1(envelope.payload)
      if (e.sourceType !== 'purchase.order') return
      await ctx.commands.dispatch(RecordStockReceipt, {
        sourceType: e.sourceType,
        orderId: e.sourceId,
        documentId: e.transferId,
        documentNo: e.transferNo,
        lines: e.lines.filter((l) => l.sourceLineId).map((l) => ({ lineId: l.sourceLineId, qty: l.qty })),
      })
    },
  })
  subscribe.register({
    name: 'purchase.order-stock-return',
    event: ReturnShippedV1,
    async handle(envelope, ctx) {
      const e = parseTransferDoneV1(envelope.payload)
      if (e.sourceType !== 'purchase.order') return
      await ctx.commands.dispatch(RecordStockReturnToSupplier, {
        sourceType: e.sourceType,
        orderId: e.sourceId,
        documentId: e.transferId,
        documentNo: e.transferNo,
        date: e.doneDate,
        lines: e.lines.filter((l) => l.sourceLineId).map((l) => ({ lineId: l.sourceLineId, qty: l.qty })),
      })
    },
  })
  subscribe.register({
    name: 'purchase.return-shipment-cancelled',
    event: TransferCancelledV1,
    async handle(envelope, ctx) {
      const e = parseTransferCancelledV1(envelope.payload)
      if (e.sourceType !== 'purchase.return') return
      await ctx.commands.dispatch(RecordReturnShipmentCancelled, { returnId: e.sourceId, documentNo: e.transferNo })
    },
  })
  subscribe.register({
    name: 'purchase.vendor-bill-posted',
    event: InvoicePostedV1,
    async handle(envelope, ctx) {
      const bill = toInboundBill(envelope.payload)
      if (!bill.lines.length) return
      await ctx.commands.dispatch(RecordVendorBill, bill)
    },
  })
  subscribe.register({
    name: 'purchase.vendor-bill-cancelled',
    event: InvoiceCancelledV1,
    async handle(envelope, ctx) {
      await ctx.commands.dispatch(CancelVendorBill, toInboundBillCancel(envelope.payload))
    },
  })
  subscribe.register({
    name: 'purchase.reorder-suggested',
    event: ReorderSuggestedV1,
    async handle(envelope, ctx) {
      await ctx.commands.dispatch(RecordReorderSuggestion, toInboundReorder(envelope.payload))
    },
  })
  subscribe.register({
    name: 'purchase.subcontract-changed',
    event: SubcontractChangedV1,
    async handle(envelope, ctx) {
      await ctx.commands.dispatch(RecordSubcontract, parseSubcontractChangedV1(envelope.payload))
    },
  })
  subscribe.register({
    name: 'purchase.quality-supplier-score',
    event: SupplierScoreUpdatedV1,
    async handle(envelope, ctx) {
      await ctx.commands.dispatch(RecordQualityScore, toInboundQualityScore(envelope.payload))
    },
  })
}

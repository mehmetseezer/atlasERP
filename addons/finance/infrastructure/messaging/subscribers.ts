/**
 * Finansın olay tüketicileri. Finance iş olayı dinlemez ("Bağımlılıklar"); yalnızca kesinleştirme
 * onayı için base onay motorunun sonucunu faturaya işler.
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
import { APPROVAL_INVOICE, APPROVAL_VENDOR_BILL } from '../../application/deps.ts'
import { ApplyInvoiceApproval } from '../../application/invoices.ts'

const OURS = new Set([APPROVAL_INVOICE, APPROVAL_VENDOR_BILL])

export function registerSubscribers(subscribe: SubscriberRegistry): void {
  subscribe.register({
    name: 'finance.invoice-approval-granted',
    event: ApprovalGrantedV1,
    async handle(envelope, ctx) {
      const e = parseApprovalGrantedV1(envelope.payload)
      if (!OURS.has(e.documentType)) return
      await ctx.commands.dispatch(ApplyInvoiceApproval, {
        requestId: e.requestId,
        documentId: e.documentId,
        decision: 'granted',
      })
    },
  })
  subscribe.register({
    name: 'finance.invoice-approval-rejected',
    event: ApprovalRejectedV1,
    async handle(envelope, ctx) {
      const e = parseApprovalRejectedV1(envelope.payload)
      if (!OURS.has(e.documentType)) return
      await ctx.commands.dispatch(ApplyInvoiceApproval, {
        requestId: e.requestId,
        documentId: e.documentId,
        decision: 'rejected',
        reason: e.reason,
      })
    },
  })
  subscribe.register({
    name: 'finance.invoice-approval-withdrawn',
    event: ApprovalWithdrawnV1,
    async handle(envelope, ctx) {
      const e = parseApprovalWithdrawnV1(envelope.payload)
      if (!OURS.has(e.documentType)) return
      await ctx.commands.dispatch(ApplyInvoiceApproval, {
        requestId: e.requestId,
        documentId: e.documentId,
        decision: 'withdrawn',
        reason: e.comment,
      })
    },
  })
}

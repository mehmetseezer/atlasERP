/**
 * İzin talepleri: olay tüketicileri (üreten: atlas make:entity). Olay bir komuta çevrilir ve tüketicinin
 * transaction'ında çalışır; inbox aynı olayı ikinci kez işletmez.
 */
import type { SubscriberRegistry } from '@atlas/sdk'
import { ApprovalGrantedV1 as BaseApprovalGrantedV1, ApprovalRejectedV1 as BaseApprovalRejectedV1, ApprovalWithdrawnV1 as BaseApprovalWithdrawnV1, parseApprovalGrantedV1 as parseBaseApprovalGrantedV1, parseApprovalRejectedV1 as parseBaseApprovalRejectedV1, parseApprovalWithdrawnV1 as parseBaseApprovalWithdrawnV1 } from '@atlas/addon-base/contracts'
import { ApplyLeaveRequestApproval } from '../../application/leave-request-events.ts'
import { LeaveRequestApprovals } from '../../application/leave-request.ts'

const APPROVAL_TYPES = new Set(Object.values(LeaveRequestApprovals))

export function registerLeaveRequestEvents(subscribe: SubscriberRegistry): void {
  subscribe.register({
    name: 'hr.leave-request-approval-granted',
    event: BaseApprovalGrantedV1,
    async handle({ payload }, ctx) {
      const e = parseBaseApprovalGrantedV1(payload)
      if (!APPROVAL_TYPES.has(e.documentType)) return
      await ctx.commands.dispatch(ApplyLeaveRequestApproval, {
        requestId: e.requestId,
        documentType: e.documentType,
        documentId: e.documentId,
        decision: 'granted',
      })
    },
  })
  subscribe.register({
    name: 'hr.leave-request-approval-rejected',
    event: BaseApprovalRejectedV1,
    async handle({ payload }, ctx) {
      const e = parseBaseApprovalRejectedV1(payload)
      if (!APPROVAL_TYPES.has(e.documentType)) return
      await ctx.commands.dispatch(ApplyLeaveRequestApproval, {
        requestId: e.requestId,
        documentType: e.documentType,
        documentId: e.documentId,
        decision: 'rejected',
        reason: e.reason,
      })
    },
  })
  subscribe.register({
    name: 'hr.leave-request-approval-withdrawn',
    event: BaseApprovalWithdrawnV1,
    async handle({ payload }, ctx) {
      const e = parseBaseApprovalWithdrawnV1(payload)
      if (!APPROVAL_TYPES.has(e.documentType)) return
      await ctx.commands.dispatch(ApplyLeaveRequestApproval, {
        requestId: e.requestId,
        documentType: e.documentType,
        documentId: e.documentId,
        decision: 'withdrawn',
        reason: e.comment,
      })
    },
  })
}

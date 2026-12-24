/**
 * Onay motoru sözleşmeleri (Modül Kitapçığı 5.3; base sözleşmeleri). Onaylanabilir belgesi olan
 * modül belgeyi `RequestApproval` ile akışa sokar, `base.approval-granted.v1` ve
 * `base.approval-rejected.v1` ve `base.approval-withdrawn.v1` olaylarını dinleyip belgesinin
 * durumunu değiştirir.
 * Eşleşen kural yoksa `RequestApproval` `required: false` döner; belge onaysız onaylanır.
 */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type ApproverTypeDto = 'user' | 'role_any' | 'role_all'
export type ApprovalStatusDto = 'pending' | 'approved' | 'rejected' | 'withdrawn'

export interface ApprovalStepDto {
  readonly step: number
  readonly approverType: ApproverTypeDto
  /** Kullanıcı ya da rol kimliği. */
  readonly approverId: string
  readonly approverName: string
}

export interface ApprovalRuleDto {
  readonly id: string
  readonly name: string
  readonly documentType: string
  readonly priority: number
  readonly minAmount: string | null
  readonly maxAmount: string | null
  readonly currency: string | null
  readonly isActive: boolean
  readonly steps: readonly ApprovalStepDto[]
  readonly version: number
}

export interface ApprovalRuleInput {
  readonly name: string
  readonly documentType: string
  readonly priority: number
  readonly minAmount?: string | null
  readonly maxAmount?: string | null
  readonly currency?: string | null
  readonly isActive?: boolean
  readonly steps: ReadonlyArray<{ readonly approverType: ApproverTypeDto; readonly approverId: string }>
}

export interface ApprovalActionDto {
  readonly step: number
  readonly userId: string
  readonly userName: string
  /** Vekâleten yapılan işlemde asıl onaylayıcı (iş kuralı 9). */
  readonly onBehalfOf: string | null
  readonly onBehalfOfName: string | null
  readonly action: 'approve' | 'reject' | 'withdraw'
  readonly comment: string
  readonly at: string
}

export interface ApprovalRequestDto {
  readonly id: string
  readonly no: string
  readonly documentType: string
  readonly documentId: string
  readonly documentNo: string
  readonly title: string
  readonly amount: string | null
  readonly currency: string | null
  readonly link: string | null
  readonly ruleId: string
  readonly ruleName: string
  readonly step: number
  readonly stepCount: number
  readonly status: ApprovalStatusDto
  readonly requestedBy: string
  readonly requestedByName: string
  readonly requestedAt: string
  readonly decidedAt: string | null
}

export interface ApprovalRequestDetailDto extends ApprovalRequestDto {
  readonly steps: ReadonlyArray<
    ApprovalStepDto & {
      readonly approvers: ReadonlyArray<{ readonly id: string; readonly name: string; readonly approved: boolean }>
      readonly state: 'done' | 'current' | 'waiting' | 'skipped'
    }
  >
  readonly actions: readonly ApprovalActionDto[]
  /** Oturumdaki kullanıcı bu adımda onay/ret verebilir mi; veremiyorsa nedeni. */
  readonly canAct: boolean
  readonly cannotActReason: string | null
  readonly canWithdraw: boolean
}

export interface RequestApprovalInput {
  readonly documentType: string
  readonly documentId: string
  readonly documentNo: string
  readonly title: string
  readonly amount?: string | null
  readonly currency?: string | null
  /** Belgenin uygulama içi yolu (`/sales/orders/…`). */
  readonly link?: string | null
  /**
   * Talep sahibi. Yalnızca sistem kimliğiyle (olay tüketicisi) açılan talepte geçerlidir; kullanıcı
   * oturumunda talep her zaman oturum sahibinindir.
   */
  readonly requestedBy?: string
}

export type RequestApprovalResult =
  { readonly required: false } | { readonly required: true; readonly requestId: string; readonly no: string }

export const ListApprovalRules = defineQuery<Record<string, never>, ApprovalRuleDto[]>('base.list-approval-rules.v1')
export const GetApprovalRule = defineQuery<{ readonly id: string }, ApprovalRuleDto>('base.get-approval-rule.v1')
export const CreateApprovalRule = defineCommand<ApprovalRuleInput, ApprovalRuleDto>('base.create-approval-rule.v1')
export const UpdateApprovalRule = defineCommand<
  ApprovalRuleInput & { readonly id: string; readonly version: number },
  ApprovalRuleDto
>('base.update-approval-rule.v1')

/**
 * Sahip modülün belgesi iptal edilince açık onay talebini kapatır. Talep sahibi olmak gerekmez;
 * belge kimliği talebinkiyle eşleşmelidir. Kapanmış talep değişmez.
 */
export const CancelApproval = defineCommand<
  { readonly requestId: string; readonly documentId: string; readonly comment?: string },
  void
>('base.cancel-approval.v1')
export const RequestApproval = defineCommand<RequestApprovalInput, RequestApprovalResult>('base.request-approval.v1')
export const ApproveRequest = defineCommand<{ readonly id: string; readonly comment?: string }, ApprovalRequestDto>(
  'base.approve-request.v1'
)
/** Gerekçe zorunludur. */
export const RejectRequest = defineCommand<{ readonly id: string; readonly comment: string }, ApprovalRequestDto>(
  'base.reject-request.v1'
)
/** Yalnızca talep sahibi geri çekebilir. */
export const WithdrawApproval = defineCommand<{ readonly id: string; readonly comment?: string }, ApprovalRequestDto>(
  'base.withdraw-approval.v1'
)

export const ListApprovalRequests = defineQuery<
  { readonly status?: ApprovalStatusDto; readonly scope?: 'all' | 'mine' | 'to-me' },
  ApprovalRequestDto[]
>('base.list-approval-requests.v1')
export const GetApprovalRequest = defineQuery<{ readonly id: string }, ApprovalRequestDetailDto>(
  'base.get-approval-request.v1'
)

// --- Vekâlet (iş kuralı 9) ---------------------------------------------------------------------

export interface DelegationDto {
  readonly id: string
  readonly userId: string
  readonly userName: string
  readonly delegateId: string
  readonly delegateName: string
  /** YYYY-AA-GG, iki uç dahil */
  readonly validFrom: string
  readonly validTo: string
  /** Boş: bütün belge türleri */
  readonly documentTypes: readonly string[]
  readonly reason: string
  /** Bugün geçerli mi */
  readonly active: boolean
  readonly createdAt: string
}

export interface CreateDelegationInput {
  /** Verilmezse oturumdaki kullanıcı; başkası için base.delegation.manage gerekir. */
  readonly userId?: string
  readonly delegateId: string
  readonly validFrom: string
  readonly validTo: string
  readonly documentTypes?: readonly string[]
  readonly reason?: string
}

/** Kendi vekâletleri; scope 'all' için base.delegation.manage gerekir. */
export const ListDelegations = defineQuery<{ readonly scope?: 'mine' | 'all' }, DelegationDto[]>(
  'base.list-delegations.v1'
)
export const CreateDelegation = defineCommand<CreateDelegationInput, DelegationDto>('base.create-delegation.v1')
/** Vekâleti veren, vekil ya da base.delegation.manage sahibi kaldırabilir. */
export const RevokeDelegation = defineCommand<{ readonly id: string }, void>('base.revoke-delegation.v1')

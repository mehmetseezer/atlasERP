import { defineEvent } from '@atlas/sdk'

/** Onay olayları (Modül Kitapçığı 5.3). Sahip modül `granted` olayında belgesini onaylar. */
export interface ApprovalEventBase {
  readonly requestId: string
  readonly companyId: string
  readonly documentType: string
  readonly documentId: string
  readonly documentNo: string
  /** Talebi açan kullanıcı; sahip modül sonraki onay adımını onun adına açabilir. */
  readonly requestedBy?: string
}

export interface ApprovalRequestedV1Payload extends ApprovalEventBase {
  readonly step: number
  readonly approverIds: readonly string[]
}
export interface ApprovalGrantedV1Payload extends ApprovalEventBase {
  readonly approvedBy: string
}
export interface ApprovalRejectedV1Payload extends ApprovalEventBase {
  readonly rejectedBy: string
  readonly reason: string
}
/** Talep sahibi talebi geri çekti: sahip modül belgesini taslağa döndürür. */
export interface ApprovalWithdrawnV1Payload extends ApprovalEventBase {
  readonly withdrawnBy: string
  readonly comment: string
}

export const ApprovalRequestedV1 = defineEvent<ApprovalRequestedV1Payload>('base.approval-requested.v1')
export const ApprovalGrantedV1 = defineEvent<ApprovalGrantedV1Payload>('base.approval-granted.v1')
export const ApprovalRejectedV1 = defineEvent<ApprovalRejectedV1Payload>('base.approval-rejected.v1')
export const ApprovalWithdrawnV1 = defineEvent<ApprovalWithdrawnV1Payload>('base.approval-withdrawn.v1')

function base(payload: unknown): ApprovalEventBase & Record<string, unknown> {
  const v = payload as Record<string, unknown> | null
  for (const key of ['requestId', 'companyId', 'documentType', 'documentId', 'documentNo']) {
    if (typeof v?.[key] !== 'string' || v[key] === '') throw new Error(`${key} boş olmayan metin olmalı`)
  }
  return v as ApprovalEventBase & Record<string, unknown>
}

const pick = (v: ApprovalEventBase): ApprovalEventBase => ({
  requestId: v.requestId,
  companyId: v.companyId,
  documentType: v.documentType,
  documentId: v.documentId,
  documentNo: v.documentNo,
  ...(typeof v.requestedBy === 'string' && v.requestedBy ? { requestedBy: v.requestedBy } : {}),
})

export function parseApprovalRequestedV1(payload: unknown): ApprovalRequestedV1Payload {
  const v = base(payload)
  if (typeof v.step !== 'number' || !Number.isInteger(v.step) || v.step < 1)
    throw new Error('step pozitif tamsayı olmalı')
  if (!Array.isArray(v.approverIds) || v.approverIds.some((id) => typeof id !== 'string')) {
    throw new Error('approverIds metin dizisi olmalı')
  }
  return { ...pick(v), step: v.step, approverIds: [...(v.approverIds as string[])] }
}

export function parseApprovalGrantedV1(payload: unknown): ApprovalGrantedV1Payload {
  const v = base(payload)
  if (typeof v.approvedBy !== 'string' || v.approvedBy === '') throw new Error('approvedBy boş olmayan metin olmalı')
  return { ...pick(v), approvedBy: v.approvedBy }
}

export function parseApprovalRejectedV1(payload: unknown): ApprovalRejectedV1Payload {
  const v = base(payload)
  if (typeof v.rejectedBy !== 'string' || v.rejectedBy === '') throw new Error('rejectedBy boş olmayan metin olmalı')
  if (typeof v.reason !== 'string' || v.reason === '') throw new Error('reason boş olmayan metin olmalı')
  return { ...pick(v), rejectedBy: v.rejectedBy, reason: v.reason }
}

export function parseApprovalWithdrawnV1(payload: unknown): ApprovalWithdrawnV1Payload {
  const v = base(payload)
  if (typeof v.withdrawnBy !== 'string' || v.withdrawnBy === '') throw new Error('withdrawnBy boş olmayan metin olmalı')
  if (typeof v.comment !== 'string') throw new Error('comment metin olmalı')
  return { ...pick(v), withdrawnBy: v.withdrawnBy, comment: v.comment }
}

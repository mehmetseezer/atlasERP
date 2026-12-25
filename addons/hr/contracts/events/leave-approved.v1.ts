/**
 * Integration event sözleşmesi: hr.leave-approved.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface LeaveApprovedV1Payload {
  readonly leaveRequestId: string
  readonly employeeId: string
  readonly leaveTypeCode: string
  readonly isPaid?: boolean
  readonly startDate: string
  readonly endDate: string
  readonly days: string
  readonly documentNo?: string
}

export const LeaveApprovedV1 = defineEvent<LeaveApprovedV1Payload>('hr.leave-approved.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseLeaveApprovedV1(payload: unknown): LeaveApprovedV1Payload {
  const v = (payload ?? {}) as Partial<LeaveApprovedV1Payload>
  if (typeof v.leaveRequestId !== 'string' || v.leaveRequestId.length === 0) throw new Error('leaveRequestId boş olmayan metin olmalı')
  if (typeof v.employeeId !== 'string' || v.employeeId.length === 0) throw new Error('employeeId boş olmayan metin olmalı')
  if (typeof v.leaveTypeCode !== 'string' || v.leaveTypeCode.length === 0) throw new Error('leaveTypeCode boş olmayan metin olmalı')
  if (v.isPaid !== undefined && typeof v.isPaid !== 'boolean') throw new Error('isPaid mantıksal değer olmalı')
  if (typeof v.startDate !== 'string') throw new Error('startDate metin olmalı')
  if (typeof v.endDate !== 'string') throw new Error('endDate metin olmalı')
  if (typeof v.days !== 'string') throw new Error('days metin olmalı')
  if (v.documentNo !== undefined && typeof v.documentNo !== 'string') throw new Error('documentNo metin olmalı')
  return {
    leaveRequestId: v.leaveRequestId!,
    employeeId: v.employeeId!,
    leaveTypeCode: v.leaveTypeCode!,
    ...(v.isPaid !== undefined ? { isPaid: v.isPaid } : {}),
    startDate: v.startDate!,
    endDate: v.endDate!,
    days: v.days!,
    ...(v.documentNo !== undefined ? { documentNo: v.documentNo } : {}),
  }
}

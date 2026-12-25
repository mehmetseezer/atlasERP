/**
 * Integration event sözleşmesi: hr.employee-terminated.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface EmployeeTerminatedV1Payload {
  readonly employeeId: string
  readonly employmentId: string
  readonly terminationCode: string
  readonly lastDay: string
  readonly remainingLeaveDays: string
}

export const EmployeeTerminatedV1 = defineEvent<EmployeeTerminatedV1Payload>('hr.employee-terminated.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseEmployeeTerminatedV1(payload: unknown): EmployeeTerminatedV1Payload {
  const v = (payload ?? {}) as Partial<EmployeeTerminatedV1Payload>
  if (typeof v.employeeId !== 'string' || v.employeeId.length === 0) throw new Error('employeeId boş olmayan metin olmalı')
  if (typeof v.employmentId !== 'string' || v.employmentId.length === 0) throw new Error('employmentId boş olmayan metin olmalı')
  if (typeof v.terminationCode !== 'string' || v.terminationCode.length === 0) throw new Error('terminationCode boş olmayan metin olmalı')
  if (typeof v.lastDay !== 'string') throw new Error('lastDay metin olmalı')
  if (typeof v.remainingLeaveDays !== 'string') throw new Error('remainingLeaveDays metin olmalı')
  return {
    employeeId: v.employeeId!,
    employmentId: v.employmentId!,
    terminationCode: v.terminationCode!,
    lastDay: v.lastDay!,
    remainingLeaveDays: v.remainingLeaveDays!,
  }
}

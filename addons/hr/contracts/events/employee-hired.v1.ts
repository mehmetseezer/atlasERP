/**
 * Integration event sözleşmesi: hr.employee-hired.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface EmployeeHiredV1Payload {
  readonly employeeId: string
  readonly employmentId: string
  readonly departmentId: string
  readonly positionId: string
  readonly startDate: string
}

export const EmployeeHiredV1 = defineEvent<EmployeeHiredV1Payload>('hr.employee-hired.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseEmployeeHiredV1(payload: unknown): EmployeeHiredV1Payload {
  const v = (payload ?? {}) as Partial<EmployeeHiredV1Payload>
  if (typeof v.employeeId !== 'string' || v.employeeId.length === 0) throw new Error('employeeId boş olmayan metin olmalı')
  if (typeof v.employmentId !== 'string' || v.employmentId.length === 0) throw new Error('employmentId boş olmayan metin olmalı')
  if (typeof v.departmentId !== 'string' || v.departmentId.length === 0) throw new Error('departmentId boş olmayan metin olmalı')
  if (typeof v.positionId !== 'string' || v.positionId.length === 0) throw new Error('positionId boş olmayan metin olmalı')
  if (typeof v.startDate !== 'string') throw new Error('startDate metin olmalı')
  return {
    employeeId: v.employeeId!,
    employmentId: v.employmentId!,
    departmentId: v.departmentId!,
    positionId: v.positionId!,
    startDate: v.startDate!,
  }
}

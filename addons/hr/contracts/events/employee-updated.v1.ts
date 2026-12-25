/**
 * Integration event sözleşmesi: hr.employee-updated.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface EmployeeUpdatedV1Payload {
  readonly employeeId: string
  readonly departmentId: string
  readonly positionId: string
  readonly managerId?: string
}

export const EmployeeUpdatedV1 = defineEvent<EmployeeUpdatedV1Payload>('hr.employee-updated.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseEmployeeUpdatedV1(payload: unknown): EmployeeUpdatedV1Payload {
  const v = (payload ?? {}) as Partial<EmployeeUpdatedV1Payload>
  if (typeof v.employeeId !== 'string' || v.employeeId.length === 0) throw new Error('employeeId boş olmayan metin olmalı')
  if (typeof v.departmentId !== 'string' || v.departmentId.length === 0) throw new Error('departmentId boş olmayan metin olmalı')
  if (typeof v.positionId !== 'string' || v.positionId.length === 0) throw new Error('positionId boş olmayan metin olmalı')
  if (v.managerId !== undefined && typeof v.managerId !== 'string') throw new Error('managerId metin olmalı')
  return {
    employeeId: v.employeeId!,
    departmentId: v.departmentId!,
    positionId: v.positionId!,
    ...(v.managerId !== undefined ? { managerId: v.managerId } : {}),
  }
}

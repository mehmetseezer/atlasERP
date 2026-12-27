/** İzin hak edişleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Kaynak seçenekleri */
export const LeaveEntitlementSourceOptions = translated([
  { value: 'seniority', label: 'Kıdem' },
  { value: 'manual', label: 'Elle' },
  { value: 'carryover', label: 'Devir' },
  { value: 'payout', label: 'Çıkışta kapanan' },
] as const)
export type LeaveEntitlementSource = (typeof LeaveEntitlementSourceOptions)[number]['value']

export interface LeaveEntitlementDto {
  readonly id: string
  readonly employeeId: string
  readonly typeId: string
  readonly grantedOn: string
  readonly days: string
  readonly source: LeaveEntitlementSource | null
  readonly seniorityYear: number | null
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface LeaveEntitlementInput {
  readonly employeeId: string
  readonly typeId: string
  readonly grantedOn: string
  readonly days: string
  readonly source?: LeaveEntitlementSource
  readonly notes?: string
}

/** İzin: hr.leave-entitlement.read */
export const ListLeaveEntitlements = defineQuery<Record<string, never>, LeaveEntitlementDto[]>('hr.list-leave-entitlements.v1')
/** İzin: hr.leave-entitlement.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageLeaveEntitlements = defineQuery<{ readonly grid: PageRequest }, PageResult<LeaveEntitlementDto>>('hr.page-leave-entitlements.v1')
/** İzin: hr.leave-entitlement.read */
export const GetLeaveEntitlement = defineQuery<{ readonly id: string }, LeaveEntitlementDto>('hr.get-leave-entitlement.v1')
/** İzin: hr.leave-entitlement.create */
export const CreateLeaveEntitlement = defineCommand<LeaveEntitlementInput, LeaveEntitlementDto>('hr.create-leave-entitlement.v1')
/** İzin: hr.leave-entitlement.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateLeaveEntitlement = defineCommand<
  LeaveEntitlementInput & { readonly id: string; readonly version: number },
  LeaveEntitlementDto
>('hr.update-leave-entitlement.v1')
/** İzin: hr.leave-entitlement.delete */
export const DeleteLeaveEntitlement = defineCommand<{ readonly id: string }, void>('hr.delete-leave-entitlement.v1')

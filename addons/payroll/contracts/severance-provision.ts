/** Kıdem tazminatı karşılığı sözleşmeleri (ADR-0043). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface SeveranceProvisionDto {
  readonly id: string
  readonly number: string
  /** YYYY-AA; karşılık ayın son günündeki yüktür */
  readonly month: string
  readonly leaverRate: string
  readonly notes: string
  readonly status: 'draft' | 'posted'
  readonly total: string
  readonly previousTotal: string
  /** Gidere yazılan fark; azalışta eksi */
  readonly change: string
  readonly reverseReason: string
  readonly version: number
  readonly createdAt: string
}
export interface SeveranceProvisionLineDto {
  readonly employeeId: string
  readonly employeeNo: string
  readonly employeeName: string
  readonly costCenter: string
  readonly hiredOn: string
  readonly years: number
  readonly days: number
  readonly wage: string
  readonly liability: string
  readonly provision: string
}
export interface SeveranceProvisionDetailDto extends SeveranceProvisionDto {
  readonly lines: readonly SeveranceProvisionLineDto[]
  readonly changes: ReadonlyArray<{ readonly costCenter: string; readonly change: string }>
}
export interface SeveranceProvisionInput {
  readonly leaverRate?: string
  readonly notes?: string
}

/** İzin: payroll.severance-provision.read */
export const PageSeveranceProvisions = defineQuery<{ readonly grid: PageRequest }, PageResult<SeveranceProvisionDto>>('payroll.page-severance-provisions.v1')
/** İzin: payroll.severance-provision.read */
export const GetSeveranceProvision = defineQuery<{ readonly id: string }, SeveranceProvisionDetailDto>('payroll.get-severance-provision.v1')
/** İzin: payroll.severance-provision.manage; ayrıca hr'de bütün personeli görme izni */
export const CreateSeveranceProvision = defineCommand<SeveranceProvisionInput & { readonly month: string }, SeveranceProvisionDetailDto>('payroll.create-severance-provision.v1')
/** İzin: payroll.severance-provision.manage. Taslağı güncel personel ve ücretlerle yeniden hesaplar. */
export const UpdateSeveranceProvision = defineCommand<SeveranceProvisionInput & { readonly id: string; readonly version: number }, SeveranceProvisionDetailDto>('payroll.update-severance-provision.v1')
/** İzin: payroll.severance-provision.manage. Yalnızca taslak silinir. */
export const DeleteSeveranceProvision = defineCommand<{ readonly id: string }, void>('payroll.delete-severance-provision.v1')
/** İzin: payroll.severance-provision.post. Yeniden hesaplar ve önceki karşılığa göre farkı muhasebeye gönderir. */
export const PostSeveranceProvision = defineCommand<{ readonly id: string; readonly version: number }, SeveranceProvisionDetailDto>('payroll.post-severance-provision.v1')
/** İzin: payroll.severance-provision.post. Yalnızca son kesinleşen karşılık geri alınır. */
export const ReverseSeveranceProvision = defineCommand<{ readonly id: string; readonly version: number; readonly reason: string }, SeveranceProvisionDetailDto>('payroll.reverse-severance-provision.v1')

/** Belge takibi, vardiya planı, organizasyon şeması, çıkış uyarısı ve personel self servis sözleşmeleri. */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { AssetIssueDto } from './asset-issue.ts'
import type { EmployeeDocumentDto } from './employee-document.ts'
import type { EmployeeDto } from './employee.ts'
import type { ExpenseDto } from './expense.ts'
import type { LeaveRequestDto } from './leave-request.ts'
import type { LeaveBalanceDto } from './people.ts'

export const DocumentStateOptions = translated([
  { value: 'missing', label: 'Eksik' },
  { value: 'expired', label: 'Süresi doldu' },
  { value: 'expiring', label: 'Süresi doluyor' },
] as const)
export type DocumentState = (typeof DocumentStateOptions)[number]['value']
export interface DocumentGapDto {
  readonly employeeId: string
  readonly employeeNumber: string
  readonly employeeName: string
  readonly typeId: string
  readonly typeName: string
  readonly state: DocumentState
  /** Eksik belgede boş */
  readonly documentId: string | null
  readonly validUntil: string | null
}
/**
 * İzin: hr.employee-document.read. Çalışan personelin eksik, süresi dolmuş ve 30 gün içinde dolacak belgeleri. Aynı
 * türde birden çok belge varsa geçerliliği en geç biten sayılır.
 */
export const ListDocumentGaps = defineQuery<Record<string, never>, DocumentGapDto[]>('hr.list-document-gaps.v1')

export interface ShiftPlanCellDto {
  readonly date: string
  /** Vardiyanın adı ve saatleri; o gün çalışılmıyorsa boş */
  readonly shift: { readonly id: string; readonly code: string; readonly name: string; readonly hours: string } | null
  /** Tam gün izinli */
  readonly onLeave: boolean
  /** Resmî tatilin adı */
  readonly holiday: string
}
export interface ShiftPlanDto {
  readonly from: string
  readonly days: readonly string[]
  readonly rows: ReadonlyArray<{ readonly employeeId: string; readonly name: string; readonly number: string; readonly cells: readonly ShiftPlanCellDto[] }>
}
/** İzin: hr.shift-assignment.read. Tarihin haftası, pazartesiden pazara; tarih boşsa bu hafta. */
export const GetShiftPlan = defineQuery<{ readonly date?: string }, ShiftPlanDto>('hr.get-shift-plan.v1')

export interface OrgUnitDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly parentId: string | null
  readonly managerName: string
  readonly people: ReadonlyArray<{ readonly id: string; readonly name: string; readonly position: string; readonly manages: boolean }>
  readonly positions: ReadonlyArray<{ readonly title: string; readonly filled: number; readonly headcount: number | null }>
}
/**
 * İzin: hr.department.read. Bütün departmanlar; kişi ve pozisyon adları kayıt kuralına bakmadan görünür, başka personel
 * bilgisi taşımaz.
 */
export const GetOrgChart = defineQuery<Record<string, never>, OrgUnitDto[]>('hr.get-org-chart.v1')

/** İzin: hr.employment.read. İşten çıkıştan önce kapatılması gerekenler: iade edilmemiş zimmet, sonuçlanmamış masraf. */
export const GetEmploymentWarnings = defineQuery<{ readonly id: string }, readonly string[]>('hr.get-employment-warnings.v1')

export interface MyStaffDto {
  readonly employee: EmployeeDto
  readonly department: string
  readonly position: string
  readonly manager: string
  readonly balance: LeaveBalanceDto
  readonly leaveRequests: ReadonlyArray<LeaveRequestDto & { readonly typeName: string }>
  readonly documents: ReadonlyArray<EmployeeDocumentDto & { readonly typeName: string }>
  readonly gaps: readonly DocumentGapDto[]
  readonly assets: readonly AssetIssueDto[]
  readonly expenses: readonly ExpenseDto[]
  readonly week: readonly ShiftPlanCellDto[]
}
export interface AssetHandoverDto {
  readonly asset: AssetIssueDto
  readonly employeeName: string
  readonly employeeNumber: string
  readonly department: string
  readonly position: string
  readonly issuedBy: string
  readonly company: { readonly name: string; readonly address: string; readonly logoUrl: string; readonly facts: ReadonlyArray<{ readonly label: string; readonly value: string }> }
}
/** İzin: hr.asset-issue.read. Zimmet tutanağının bilgileri. */
export const GetAssetHandover = defineQuery<{ readonly id: string }, AssetHandoverDto>('hr.get-asset-handover.v1')

/** İzin: hr.self-service.use. Oturumdaki kullanıcının personel kaydı; kullanıcı bir personele bağlı değilse null. */
export const GetMyStaff = defineQuery<Record<string, never>, MyStaffDto | null>('hr.get-my-staff.v1')
export interface MyContactInput {
  readonly version: number
  readonly phone?: string
  readonly address?: string
  readonly emergencyName?: string
  readonly emergencyPhone?: string
}
/** İzin: hr.self-service.use. Kişi yalnızca kendi iletişim bilgilerini değiştirir. */
export const UpdateMyContact = defineCommand<MyContactInput, void>('hr.update-my-contact.v1')

/** İzin: hr.expense.read. Masraf talebinin onay kararı ve uyarıları; ödemeyi finans yapıyorsa `financePays` doğrudur. */
export interface ExpenseCheckDto {
  readonly canDecide: boolean
  readonly financePays: boolean
  readonly warnings: readonly string[]
}
export const GetExpenseCheck = defineQuery<{ readonly id: string }, ExpenseCheckDto>('hr.get-expense-check.v1')

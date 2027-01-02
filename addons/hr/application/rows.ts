/**
 * Personel, istihdam ve izin kurallarının birlikte kullandığı satır tipleri ve tablolar. Kurallar birbirinin
 * tablosunu okur; tipler burada durunca dosyalar döngüyle import etmez.
 */
import type { ScopedTable } from '@atlas/sdk'
import type { DepartmentRow } from './department.ts'
import type { DocumentRequirementRow } from './document-requirement.ts'
import type { DocumentTypeRow } from './document-type.ts'
import type { ExpenseCategoryRow } from './expense-category.ts'
import type { ExpenseLineRow } from './expense-line.ts'
import type { ShiftRow } from './shift.ts'
import type { PositionRow } from './position.ts'
import type { HolidayRow } from './holiday.ts'
import type { LeaveEntitlementRow } from './leave-entitlement.ts'
import type { LeaveTypeRow } from './leave-type.ts'
import type { SettingsRow } from './settings.ts'
import type { TerminationCodeRow } from './termination-code.ts'

export type EmployeeRow = {
  id: string
  company_id: string
  number: string
  name: string
  first_name: string
  last_name: string
  stage: string | null
  department_id: string | null
  position_id: string | null
  manager_id: string | null
  hired_on: string | null
  left_on: string | null
  birth_date: string
  gender: string | null
  marital_status: string | null
  children_count: number | null
  email: string
  phone: string
  address: string
  emergency_name: string
  emergency_phone: string
  user_id: string | null
  notes: string
  version: number
  created_at: string
  updated_at: string
}

export type EmploymentRow = {
  id: string
  company_id: string
  number: string
  employee_id: string
  start_date: string
  department_id: string
  position_id: string
  manager_id: string | null
  contract_type: string
  work_type: string
  probation_end: string | null
  sgk_workplace: string
  sgk_no: string
  contract_end: string | null
  notice_on: string | null
  end_date: string | null
  termination_code_id: string | null
  termination_reason: string
  remaining_leave: string | null
  status: string
  version: number
  created_at: string
  updated_at: string
}

/** Verilen SGK bildirimi; `event_date` bildirilen giriş, çıkış ya da rapor sonudur. */
export type SgkFilingRow = {
  id: string
  company_id: string
  kind: string
  source_id: string
  event_date: string
  filed_on: string
  reference: string
  version: number
  created_at: string
  updated_at: string
}

export type LeaveRequestRow = {
  id: string
  company_id: string
  number: string
  employee_id: string
  type_id: string
  start_date: string
  end_date: string
  half_day: number
  days: string | null
  document_no: string
  reason: string
  approver_user_id: string | null
  reject_reason: string
  status: string
  approval_request_id: string | null
  approval_note: string
  version: number
  created_at: string
  updated_at: string
}

/** Şifreli kimlik bilgileri: kolonlardaki değer yalnızca application/identity.ts içinde çözülür. */
export type EmployeeIdentityRow = {
  id: string
  company_id: string
  employee_id: string
  national_id: string
  national_id_index: string | null
  iban: string
  disability_degree: string
  version: number
  updated_at: string
}

export type AssetIssueRow = {
  id: string
  company_id: string
  number: string
  employee_id: string
  item: string
  category: string
  asset_ref: string
  serial_no: string
  issued_on: string
  due_on: string | null
  issue_condition: string
  issued_by_user_id: string | null
  returned_on: string | null
  return_condition: string
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

export type EmployeeDocumentRow = {
  id: string
  company_id: string
  number: string
  employee_id: string
  type_id: string
  document_no: string
  issued_on: string
  valid_until: string | null
  responsible_user_id: string | null
  notes: string
  version: number
  created_at: string
  updated_at: string
}

export type ShiftAssignmentRow = {
  id: string
  company_id: string
  employee_id: string
  shift_id: string
  start_date: string
  end_date: string | null
  planned_by_user_id: string | null
  notes: string
  version: number
  created_at: string
  updated_at: string
}

export type ExpenseRow = {
  id: string
  company_id: string
  number: string
  employee_id: string
  subject: string
  approver_user_id: string | null
  reject_reason: string
  payment_no: string
  notes: string
  status: string
  approval_request_id: string | null
  approval_note: string
  tax_amount_total: string | null
  amount_total: string | null
  version: number
  created_at: string
  updated_at: string
}

/** Kimin kimi gördüğünü belirleyen tablolar */
export interface PeopleTables {
  readonly employees: ScopedTable<EmployeeRow>
  readonly departments: ScopedTable<DepartmentRow>
}
export interface LeaveTables extends PeopleTables {
  readonly employments: ScopedTable<EmploymentRow>
  readonly leaveTypes: ScopedTable<LeaveTypeRow>
  readonly leaveEntitlements: ScopedTable<LeaveEntitlementRow>
  readonly leaveRequests: ScopedTable<LeaveRequestRow>
  readonly holidays: ScopedTable<HolidayRow>
  readonly settings: ScopedTable<SettingsRow>
}
export interface EmploymentTables extends LeaveTables {
  readonly terminationCodes: ScopedTable<TerminationCodeRow>
  readonly sgkFilings: ScopedTable<SgkFilingRow>
}

export interface DocumentTypeTables {
  readonly documentTypes: ScopedTable<DocumentTypeRow>
}
/** Belge takibi, vardiya planı, masraf ve self servis ekranlarının okuduğu tablolar */
export interface StaffTables extends EmploymentTables, DocumentTypeTables {
  readonly positions: ScopedTable<PositionRow>
  readonly assetIssues: ScopedTable<AssetIssueRow>
  readonly documentRequirements: ScopedTable<DocumentRequirementRow>
  readonly employeeDocuments: ScopedTable<EmployeeDocumentRow>
  readonly shifts: ScopedTable<ShiftRow>
  readonly shiftAssignments: ScopedTable<ShiftAssignmentRow>
  readonly expenses: ScopedTable<ExpenseRow>
  readonly expenseLines: ScopedTable<ExpenseLineRow>
  readonly expenseCategories: ScopedTable<ExpenseCategoryRow>
  readonly employeeIdentities: ScopedTable<EmployeeIdentityRow>
}

/**
 * Personel, istihdam ve izin kurallarının birlikte kullandığı satır tipleri ve tablolar. Kurallar birbirinin
 * tablosunu okur; tipler burada durunca dosyalar döngüyle import etmez.
 */
import type { ScopedTable } from '@atlas/sdk'
import type { DepartmentRow } from './department.ts'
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
  end_date: string | null
  termination_code_id: string | null
  termination_reason: string
  remaining_leave: string | null
  status: string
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
}
